@echo off
setlocal
pushd "%~dp0"
where python.exe >nul 2>&1
if errorlevel 1 goto try_py
python.exe -X utf8 -B "%~dp0coach.py"
goto finished

:try_py
where py.exe >nul 2>&1
if errorlevel 1 goto missing_python
py.exe -3 -X utf8 -B "%~dp0coach.py"
goto finished

:missing_python
echo Python 3.10 or later is required.
echo Install Python and reopen this launcher.
pause
popd
exit /b 1

:finished
if errorlevel 1 pause
popd
