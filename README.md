# 数学建模赛前辅导 Skill

把任意数学建模竞赛的题面、真题 PDF、表格或自编题交给 `math-modeling-coach`。Skill 会先给教师一份能直接讲课的讲解，再给学生一条能独立完成的求解路线，最后按题面和数据逐问求解并核验。每次从新题和附件开始，数据不足时先给出可完成的推导和复算步骤。

**[下载单独的 Skill ZIP](math-modeling-coach.zip)** · [查看 Skill 源码](.agents/skills/math-modeling-coach/SKILL.md)

## 在 DeepSeek Harness 使用

1. 从仓库首页点 **Code → Download ZIP**，解压整个仓库。用 Git 克隆也可以。
2. 在 DeepSeek Harness 左侧工作区旁点新增，选择解压后的仓库根目录 `cumcm-coach-main`（克隆时通常是 `cumcm-coach`）。在这个工作区开一个新会话。Harness 会从仓库根目录的 `.agents/skills` 发现本 Skill。[DeepSeek Harness 工作区](https://deepseek-harness.github.io/deepseek-harness/en/guide/quickstart) · [Skill 发现规则](https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/skills)
3. 在会话发「请使用 `math-modeling-coach`，先把这题讲给学生，再给求解思路并核验答案」，并附上题面和数据。想在自己的工作区用时，可以把单独 ZIP 解压出的 `math-modeling-coach` 文件夹完整复制到那个工作区的 `.agents/skills/` 下。

## 在 ChatGPT 或 Codex 使用

- **ChatGPT 有 Skills 上传入口**：在侧栏打开 **Plugins → Skills → Add → Upload from your computer**，选择下载的 `math-modeling-coach.zip`。上传扫描完成后，在新会话用 `@` 选择该 Skill，附上题面和数据。上传入口受套餐和工作区管理设置影响。[ChatGPT Skills 说明](https://help.openai.com/en/articles/20001066-skills-in-chatgpt) · [技能调用说明](https://learn.chatgpt.com/docs/build-skills)
- **Codex**：打开克隆或解压后的仓库，在会话输入 `$math-modeling-coach`。用于其他仓库时，把 `math-modeling-coach` 文件夹放入该仓库的 `.agents/skills/`。 [Codex 本地技能路径](https://learn.chatgpt.com/docs/build-skills)
- **聊天界面没有 Skills 上传入口**：把解压得到的 `SKILL.md` 和 `references/modeling-playbook.md` 连同题目一起上传，明确要求模型按这两份辅导文件处理该题。

试用语句：`请使用 math-modeling-coach 处理附件。给我一份可以直接上课的逐问讲义、一套建模与求解路线，然后实际求解并检查每个结果。` 也可以指定只要教案、先给学生提示，或只核验已经写好的解法。

Skill 需要宿主能够读取相关附件并执行所需计算。具体结果取决于题目、资料和计算能力。 [Agent Skills 格式说明](https://agentskills.io/specification)

## 本地训练台

面向全国大学生数学建模竞赛的本地赛前训练应用。可离线练习、查看分层提示、自动核对数值和记录进度。配置自己的 API Key 后，可由 DeepSeek、豆包、Kimi 或 OpenAI 评阅模型假设、验证与论文表达。

项目包含四道原创专项题和一轮公开往年真题模拟。四道题覆盖整数优化、时序预测、综合评价和网络韧性，共有 30 项数值核验。题库采用模拟数据。评价维度参考国赛章程，应用的反馈用于备赛，不代表正式赛题评分。 [国赛章程与参赛须知](https://www.mcm.edu.cn/upload_cn/node/779/D3txF20S95f4041e22b41b4a1f9e0e22ac8a1389.pdf#page=5)

### 下载和启动

1. 在仓库页面选择 **Code → Download ZIP**，解压全部文件。也可以通过 Git 克隆仓库。
2. 准备 Python 3.10 或更高版本。应用只用 Python 标准库。
3. 在 Windows 双击 [`启动教练.cmd`](启动教练.cmd)。在 macOS 或 Linux，从解压后的目录运行 `python3 coach.py`。浏览器会打开训练台，也可以访问终端显示的本机地址，默认是 `http://127.0.0.1:48380/`。
4. 选择题目，阅读本轮提交要求并提交答案。核验字段按题面中的格式单独成行，例如 `最优成本 = 19`。完成后可在「训练记录」页导出。

### 配置模型

1. 在训练台打开 **模型设置**，选择服务商，填写模型 ID 和该服务商签发的 API Key。
2. 保存后点 **测试连接**。测试只发送一条固定测试消息，便于确认模型 ID、凭证、权限和网络。
3. 打开 **AI 教练**，再提交方案或向教练提问。在线评审失败时，页面会保留本地数值核验与本轮检查项。

| 服务商 | 模型栏应填什么 | 官方文档 |
| --- | --- | --- |
| DeepSeek | 预填 `deepseek-flash`，可换为账号可用的模型。 | [DeepSeek API 文档](https://api-docs.deepseek.com/zh-cn/) |
| 豆包（火山方舟） | 预填 `doubao-seed-2-1-pro-260915`。可填已开通的文本模型 ID 或推理接入点 `ep-…`。 | [火山方舟文本生成](https://docs.volcengine.com/docs/ark/text-generation?lang=zh) |
| Kimi（月之暗面中国站） | 预填 `kimi-k2.6`，可换为中国站账号可用的模型。 | [Kimi 模型参数](https://platform.kimi.com/docs/api/models-overview) |
| OpenAI（GPT） | 预填 `gpt-6.2-sol`，可换为账号可用且支持 Responses API 的模型。 | [OpenAI 模型文档](https://developers.openai.com/api/docs/models/gpt-6.2-sol) |

网页输入的 API Key 仅保存在本机运行进程的内存中，关闭进程后需要重新输入。需要随启动自动读取时，可在自己的系统或终端环境中设置 `DEEPSEEK_API_KEY`、`ARK_API_KEY`、`MOONSHOT_API_KEY` 或 `OPENAI_API_KEY`。用 `COACH_PROVIDER` 指定 `deepseek`、`doubao`、`kimi` 或 `openai`，用 `COACH_MODEL` 指定账号可用的模型 ID。环境变量有变化时重新启动应用。各站点的网页会员与 API 可用额度分别由该服务商管理。

训练草稿、档案和进度保存在当前浏览器的本地存储。显式启用 AI 并提交方案或问题时，应用会向所选服务商发送当前题目、答案、近期对话和训练档案。本地模式和浏览器里的密钥设置都与 GitHub 仓库分离。项目在本机回环地址运行。关闭终端可结束服务。

### 训练材料

- 原创题按阶段练习，先拆题、再验算、最后检查结果能否复现。
- 「历年真题队内模拟」适合三人协作。选择公开往年题，完成拆题、基线比较、至少一次失败情景检验，以及队友复算。
- 官方资料区收录往年赛题、讲评、论文展示和格式规范。实际参赛时按当届组委会公告确认要求。

代码和原创训练材料采用 [MIT 许可证](LICENSE)。外链资料按各发布方的条款使用。
