"""Text generation with the coach's supported API providers (stdlib only)."""

from dataclasses import dataclass
import json
import os
import re
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener


@dataclass(frozen=True)
class Provider:
    name: str
    endpoint: str
    env_key: str
    default_model: str
    model_hint: str
    key_url: str


PROVIDERS = {
    "off": Provider("本地训练", "", "", "", "", ""),
    "deepseek": Provider(
        "DeepSeek", "https://api.deepseek.com/chat/completions", "DEEPSEEK_API_KEY",
        "deepseek-flash", "也可填写帐号可用的模型 ID，例如 deepseek-v4-pro。",
        "https://platform.deepseek.com/api_keys",
    ),
    "doubao": Provider(
        "豆包（火山方舟）", "https://ark.cn-beijing.volces.com/api/v3/chat/completions", "ARK_API_KEY",
        "doubao-seed-2-1-pro-260915", "填写火山方舟中已开通的模型 ID 或推理接入点 ID（ep-…）。",
        "https://ark.volcengine.com/region:cn-beijing/apikey",
    ),
    "kimi": Provider(
        "Kimi（月之暗面中国站）", "https://api.moonshot.cn/v1/chat/completions", "MOONSHOT_API_KEY",
        "kimi-k2.6", "填写中国站帐号可用的模型 ID，例如 kimi-k2.6 或 kimi-k3。",
        "https://platform.kimi.com/console/api-keys",
    ),
    "openai": Provider(
        "OpenAI（GPT）", "https://api.openai.com/v1/responses", "OPENAI_API_KEY",
        "gpt-6.2-sol", "填写 OpenAI 项目中可调用且支持 Responses API 的模型 ID。",
        "https://platform.openai.com/api-keys",
    ),
}
MODEL_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}")
KEY_FORMAT = re.compile(r"[!-~]{1,512}")
MAX_RESPONSE_BYTES = 2_000_000
_lock = Lock()
_memory_keys: dict[str, str] = {}
_models: dict[str, str] = {}


class ProviderError(RuntimeError):
    """An error with a safe message for the coach UI."""


def _env_key(provider: Provider) -> str:
    key = os.environ.get(provider.env_key, "").strip()
    return key if KEY_FORMAT.fullmatch(key) else ""


def _initial_provider() -> str:
    requested = os.environ.get("COACH_PROVIDER", "").strip().lower()
    if requested:
        return requested if requested in PROVIDERS else "off"
    return next((name for name, provider in PROVIDERS.items() if _env_key(provider)), "off")


_selected = _initial_provider()
_initial_model = os.environ.get("COACH_MODEL", "").strip()
if _selected != "off" and MODEL_ID.fullmatch(_initial_model):
    _models[_selected] = _initial_model


def _selection() -> tuple[str, Provider, str, str, str]:
    """Read only while holding _lock. The result is the request's snapshot."""
    provider = PROVIDERS[_selected]
    model = _models.get(_selected, provider.default_model)
    memory = _memory_keys.get(_selected)
    if memory:
        return _selected, provider, model, memory, "memory"
    key = _env_key(provider)
    return _selected, provider, model, key, "env" if key else ""


def _status() -> dict:
    provider_id, provider, model, key, source = _selection()
    configured = bool(key and model and provider_id != "off")
    return {
        "aiAvailable": configured,
        "provider": provider.name,
        "settings": {"providerId": provider_id, "model": model, "configured": configured, "keySource": source},
        "providers": [
            {"id": name, "name": item.name, "defaultModel": item.default_model,
             "modelHint": item.model_hint, "keyUrl": item.key_url}
            for name, item in PROVIDERS.items()
        ],
    }


def settings_status() -> dict:
    with _lock:
        return _status()


def configure(payload: dict) -> dict:
    global _selected
    if not isinstance(payload, dict):
        raise ProviderError("模型配置格式有误。")
    provider_id = payload.get("providerId")
    raw_model = payload.get("model", "")
    raw_key = payload.get("apiKey", "")
    clear = payload.get("clearKey", False)
    if not isinstance(provider_id, str) or provider_id not in PROVIDERS:
        raise ProviderError("请选择一个受支持的模型服务商。")
    if not isinstance(raw_model, str) or not isinstance(raw_key, str) or not isinstance(clear, bool):
        raise ProviderError("模型配置格式有误。")
    model, key = raw_model.strip(), raw_key.strip()
    if model and not MODEL_ID.fullmatch(model):
        raise ProviderError("模型 ID 格式有误，请从服务商控制台复制模型或接入点 ID。")
    if key and not KEY_FORMAT.fullmatch(key):
        raise ProviderError("API Key 格式有误，请检查是否复制了空格、换行或其他内容。")
    if clear and key:
        raise ProviderError("请先清空输入框，再清除当前会话的 API Key。")
    with _lock:
        _selected = provider_id
        if provider_id == "off":
            return _status()
        if "model" in payload:
            _models[provider_id] = model or PROVIDERS[provider_id].default_model
        if clear:
            _memory_keys.pop(provider_id, None)
        if key:
            _memory_keys[provider_id] = key
        return _status()


class _NoRedirect(HTTPRedirectHandler):
    """Keep the Bearer token on the configured vendor endpoint."""

    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


def _http_message(provider: Provider, status: int) -> str:
    if 300 <= status < 400:
        detail = "接口返回了重定向，请核对网络或服务商状态。"
    elif status == 400 or status == 422:
        detail = "请核对模型 ID，以及该模型是否支持文本对话接口。"
    elif status == 401:
        detail = "API Key 校验失败，请核对密钥及其所属平台。"
    elif status == 402:
        detail = "请在服务商控制台核对账户余额和计费状态。"
    elif status == 403 or status == 404:
        detail = "请核对模型或接入点是否已开通，以及 API Key 的调用权限。"
    elif status == 429:
        detail = "请求受限，请稍后重试或检查服务商配额。"
    elif status >= 500:
        detail = "服务商暂时无法响应，请稍后重试。"
    else:
        detail = "请检查模型配置，或稍后重试。"
    return f"{provider.name} 请求失败（HTTP {status}）。{detail}"


def _request(provider: Provider, key: str, body: dict, timeout: int) -> dict:
    request = Request(
        provider.endpoint,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with build_opener(_NoRedirect()).open(request, timeout=timeout) as response:
            raw = response.read(MAX_RESPONSE_BYTES + 1)
    except HTTPError as error:
        error.close()
        raise ProviderError(_http_message(provider, error.code)) from None
    except (TimeoutError, URLError) as error:
        reason = error.reason if isinstance(error, URLError) else error
        if isinstance(reason, TimeoutError):
            raise ProviderError(f"{provider.name} 响应超时，可稍后重试或换用更快的模型。") from None
        raise ProviderError(f"无法连接 {provider.name}，请核对本机网络与服务商可用性。") from None
    except OSError:
        raise ProviderError(f"与 {provider.name} 的网络连接中断，请重试。") from None
    if len(raw) > MAX_RESPONSE_BYTES:
        raise ProviderError(f"{provider.name} 返回的数据超过应用可读取的大小。")
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, UnicodeError):
        raise ProviderError(f"{provider.name} 没有返回有效的 JSON 响应。") from None
    if not isinstance(data, dict):
        raise ProviderError(f"{provider.name} 返回了无法识别的响应。")
    if data.get("error"):
        raise ProviderError(f"{provider.name} 返回调用错误，请检查服务商控制台中的用量和模型状态。")
    return data


def _openai_text(data: dict) -> tuple[str, bool]:
    text = "\n".join(
        part["text"] for item in data.get("output", []) if item.get("type") == "message"
        for part in item.get("content", [])
        if part.get("type") == "output_text" and isinstance(part.get("text"), str)
    )
    return text, data.get("status") == "incomplete"


def _chat_text(data: dict) -> tuple[str, bool]:
    choices = data.get("choices") or []
    choice = choices[0] if choices else {}
    content = choice.get("message", {}).get("content")
    text = content if isinstance(content, str) else ""
    return text, choice.get("finish_reason") == "length"


def _generate(selection: tuple[str, Provider, str, str, str], instructions: str, prompt: str, *, probe=False) -> str:
    provider_id, provider, model, key, _ = selection
    if provider_id == "off" or not key:
        raise ProviderError("请在模型设置中选择服务商并填写 API Key。")
    limit = 2048 if probe else 8192
    if provider_id == "openai":
        data = _request(provider, key, {
            "model": model, "store": False, "max_output_tokens": limit,
            "input": [{"role": "developer", "content": instructions}, {"role": "user", "content": prompt}],
        }, 25 if probe else 90)
        parsed = _openai_text
    else:
        limit_field = "max_completion_tokens" if provider_id == "kimi" else "max_tokens"
        body = {"model": model, "stream": False, limit_field: limit,
                "messages": [{"role": "system", "content": instructions}, {"role": "user", "content": prompt}]}
        if probe and (provider_id == "deepseek" or provider_id == "kimi" and model == "kimi-k2.6"):
            body["thinking"] = {"type": "disabled"}
        if probe and provider_id == "kimi" and model.startswith("kimi-k3"):
            body["reasoning_effort"] = "low"
        data = _request(provider, key, body, 25 if probe else 90)
        parsed = _chat_text
    try:
        text, truncated = parsed(data)
    except (TypeError, AttributeError, KeyError, IndexError):
        raise ProviderError(f"{provider.name} 返回了无法识别的文本响应。") from None
    if not text.strip():
        raise ProviderError(f"{provider.name} 未返回可显示的正文，请尝试其他模型或缩短提交内容。")
    return text.strip() + ("\n\n本次模型回复达到输出上限。" if truncated else "")


def complete(instructions: str, prompt: str, *, expected: tuple[str, str]) -> str:
    with _lock:
        selection = _selection()
        if expected != (selection[0], selection[2]):
            raise ProviderError("模型设置已改变，请打开模型设置确认服务商和模型后再启用 AI。")
    return _generate(selection, instructions, prompt)


def test_connection() -> dict:
    with _lock:
        selection = _selection()
    _generate(selection, "这是一条 API 连通性测试。请只回答一个数字。", "2 + 3 等于几？", probe=True)
    return {"ok": True, "provider": selection[1].name, "model": selection[2], "message": "连接成功，模型已返回文本。"}
