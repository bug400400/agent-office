@echo off
rem 交叉编译 Windows / Linux 二进制到 dist\
cd /d %~dp0
if not exist dist mkdir dist
echo 构建 Windows amd64...
set GOOS=windows
set GOARCH=amd64
go build -trimpath -ldflags="-s -w" -o dist\agent-office-windows-amd64.exe .
echo 构建 Linux amd64...
set GOOS=linux
go build -trimpath -ldflags="-s -w" -o dist\agent-office-linux-amd64 .
echo 完成，产物在 dist 目录
dir dist
