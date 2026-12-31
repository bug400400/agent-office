// Agent Office：本地虚拟办公室，老板派活给对接 codeagent 的虚拟员工。
package main

import (
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

//go:embed web/index.html
var webEmbed embed.FS

var webFS fs.FS

func init() {
	sub, err := fs.Sub(webEmbed, "web")
	if err != nil {
		panic(err)
	}
	webFS = sub
}

func main() {
	port := flag.Int("port", 8787, "监听端口（仅 127.0.0.1）")
	dataPath := flag.String("data", "", "数据文件路径（默认 ~/.agent-office/data.json）")
	noOpen := flag.Bool("no-open", false, "启动后不自动打开浏览器")
	flag.Parse()

	path := *dataPath
	if path == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			home = "."
		}
		path = filepath.Join(home, ".agent-office", "data.json")
	}
	store, err := loadStore(path)
	if err != nil {
		log.Fatalf("加载数据失败: %v", err)
	}
	app := newApp(store)
	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	url := "http://" + addr

	fmt.Println("🏢 Agent Office 已启动")
	fmt.Printf("   办公室地址: %s\n", url)
	fmt.Printf("   数据文件:   %s\n", path)
	snap := app.snapshot()
	if snap.DemoEffective {
		fmt.Println("   模式:       演示模式（未检测到 codeagent 或已在设置中开启）")
	} else {
		fmt.Printf("   codeagent:  %s\n", snap.Settings.Command)
	}
	fmt.Println("   按 Ctrl+C 退出")

	if !*noOpen {
		go func() {
			time.Sleep(400 * time.Millisecond)
			openBrowser(url)
		}()
	}
	srv := &http.Server{Addr: addr, Handler: app.routes()}
	log.Fatal(srv.ListenAndServe())
}

// openBrowser 尽力打开默认浏览器，失败不报错。
func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}
