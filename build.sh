#!/bin/sh
# 交叉编译 Windows / Linux 二进制到 dist/
set -e
cd "$(dirname "$0")"
mkdir -p dist
echo "构建 Linux amd64..."
GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o dist/agent-office-linux-amd64 .
echo "构建 Windows amd64..."
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o dist/agent-office-windows-amd64.exe .
echo "完成："
ls -lh dist/
