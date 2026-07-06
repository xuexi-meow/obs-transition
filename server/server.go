package server

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// Server 持有 HTTP 服务器和 WebSocket 中心。
type Server struct {
	http    *http.Server
	hub     *Hub
	dataDir string
}

// New 创建一个新的 Server 实例。
func New(addr string) *Server {
	dataDir := getDataDir()
	ensureDir(dataDir)
	ensureDir(filepath.Join(dataDir, "presets"))
	ensureDir(filepath.Join(dataDir, "uploads"))
	seedDefaultPresets(dataDir)

	hub := newHub()
	go hub.run()

	mux := http.NewServeMux()
	s := &Server{
		http:    &http.Server{Addr: addr, Handler: corsMiddleware(mux)},
		hub:     hub,
		dataDir: dataDir,
	}

	// WebSocket 端点
	mux.HandleFunc("/ws", s.handleWS)

	// OBS 视图 - 提供 static/obs/ 目录下的静态文件
	obsDir := http.FileServer(http.Dir(filepath.Join(staticDir(), "obs")))
	mux.Handle("/obs/", http.StripPrefix("/obs/", obsDir))
	mux.HandleFunc("/obs", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, filepath.Join(staticDir(), "obs", "view.html"))
	})

	// WebUI - 提供 static/webui/ 目录下的静态文件
	webuiDir := http.FileServer(http.Dir(filepath.Join(staticDir(), "webui")))
	mux.Handle("/webui/", http.StripPrefix("/webui/", webuiDir))
	mux.HandleFunc("/webui", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, filepath.Join(staticDir(), "webui", "index.html"))
	})

	// API 路由
	mux.HandleFunc("/api/presets", s.handlePresets)
	mux.HandleFunc("/api/presets/", s.handlePresetByName)
	mux.HandleFunc("/api/upload", s.handleUpload)
	mux.HandleFunc("/api/images", s.handleImagesList)
	mux.HandleFunc("/api/images/", s.handleImage)
	mux.HandleFunc("/api/config", s.handleConfig)

	return s
}

// ListenAndServe 启动 HTTP 服务器。
func (s *Server) ListenAndServe() error {
	return s.http.ListenAndServe()
}

// Close 关闭服务器。
func (s *Server) Close() {
	s.http.Close()
}

// handleWS 处理 WebSocket 升级。
func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	clientType := r.URL.Query().Get("client") // "obs" 或 "control"
	if clientType == "" {
		clientType = "unknown"
	}
	serveWS(s.hub, w, r, clientType)
}

// --- 预设处理器 ---

func (s *Server) handlePresets(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.listPresets(w, r)
	case http.MethodPost:
		s.savePreset(w, r)
	default:
		http.Error(w, "不允许的方法", http.StatusMethodNotAllowed)
	}
}

func (s *Server) handlePresetByName(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/api/presets/")
	if name == "" {
		http.Error(w, "缺少预设名称", http.StatusBadRequest)
		return
	}
	switch r.Method {
	case http.MethodGet:
		s.loadPreset(w, r, name)
	case http.MethodDelete:
		s.deletePreset(w, r, name)
	default:
		http.Error(w, "不允许的方法", http.StatusMethodNotAllowed)
	}
}

func (s *Server) listPresets(w http.ResponseWriter, r *http.Request) {
	dir := filepath.Join(s.dataDir, "presets")
	entries, err := os.ReadDir(dir)
	if err != nil {
		writeJSON(w, []string{})
		return
	}
	names := make([]string, 0)
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".json") {
			names = append(names, strings.TrimSuffix(e.Name(), ".json"))
		}
	}
	writeJSON(w, names)
}

func (s *Server) savePreset(w http.ResponseWriter, r *http.Request) {
	var preset map[string]interface{}
	if err := json.NewDecoder(r.Body).Decode(&preset); err != nil {
		http.Error(w, "无效的 JSON", http.StatusBadRequest)
		return
	}
	name, ok := preset["name"].(string)
	if !ok || name == "" {
		http.Error(w, "需要预设名称", http.StatusBadRequest)
		return
	}
	name = sanitizeFilename(name)
	path := filepath.Join(s.dataDir, "presets", name+".json")
	data, _ := json.MarshalIndent(preset, "", "  ")
	if err := os.WriteFile(path, data, 0644); err != nil {
		http.Error(w, "保存预设失败", http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]string{"status": "ok", "name": name})
	s.hub.broadcast <- mustJSON(map[string]interface{}{
		"type": "presets-updated",
	})
}

func (s *Server) loadPreset(w http.ResponseWriter, r *http.Request, name string) {
	name = sanitizeFilename(name)
	path := filepath.Join(s.dataDir, "presets", name+".json")
	data, err := os.ReadFile(path)
	if err != nil {
		http.Error(w, "未找到预设", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(data)
}

func (s *Server) deletePreset(w http.ResponseWriter, r *http.Request, name string) {
	name = sanitizeFilename(name)
	path := filepath.Join(s.dataDir, "presets", name+".json")
	if err := os.Remove(path); err != nil {
		http.Error(w, "删除失败", http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]string{"status": "ok"})
	s.hub.broadcast <- mustJSON(map[string]interface{}{
		"type": "presets-updated",
	})
}

// --- 上传处理器 ---

func (s *Server) handleUpload(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "不允许的方法", http.StatusMethodNotAllowed)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 10<<20)
	if err := r.ParseMultipartForm(10 << 20); err != nil {
		http.Error(w, "文件太大", http.StatusBadRequest)
		return
	}
	file, header, err := r.FormFile("image")
	if err != nil {
		http.Error(w, "缺少图片字段", http.StatusBadRequest)
		return
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	allowedExts := map[string]bool{".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true, ".svg": true}
	if !allowedExts[ext] {
		http.Error(w, "不支持的图片格式", http.StatusBadRequest)
		return
	}

	safeName := sanitizeFilename(strings.TrimSuffix(header.Filename, ext)) + ext
	dstPath := filepath.Join(s.dataDir, "uploads", safeName)

	dst, err := os.Create(dstPath)
	if err != nil {
		http.Error(w, "保存文件失败", http.StatusInternalServerError)
		return
	}
	defer dst.Close()

	buf := make([]byte, 32*1024)
	for {
		n, err := file.Read(buf)
		if n > 0 {
			if _, writeErr := dst.Write(buf[:n]); writeErr != nil {
				http.Error(w, "写入错误", http.StatusInternalServerError)
				return
			}
		}
		if err != nil {
			break
		}
	}

	writeJSON(w, map[string]string{
		"status":   "ok",
		"filename": safeName,
		"url":      "/api/images/" + safeName,
	})

	s.hub.broadcast <- mustJSON(map[string]interface{}{
		"type": "images-updated",
	})
}

func (s *Server) handleImagesList(w http.ResponseWriter, r *http.Request) {
	dir := filepath.Join(s.dataDir, "uploads")
	entries, err := os.ReadDir(dir)
	if err != nil {
		writeJSON(w, []string{})
		return
	}
	names := make([]string, 0)
	for _, e := range entries {
		if !e.IsDir() {
			names = append(names, e.Name())
		}
	}
	writeJSON(w, names)
}

func (s *Server) handleImage(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/api/images/")
	if name == "" {
		http.Error(w, "缺少文件名", http.StatusBadRequest)
		return
	}
	name = sanitizeFilename(name)
	path := filepath.Join(s.dataDir, "uploads", name)

	if r.Method == http.MethodDelete {
		if err := os.Remove(path); err != nil {
			http.Error(w, "未找到", http.StatusNotFound)
			return
		}
		writeJSON(w, map[string]string{"status": "ok"})
		s.hub.broadcast <- mustJSON(map[string]interface{}{
			"type": "images-updated",
		})
		return
	}

	http.ServeFile(w, r, path)
}

// --- 配置处理器 ---

func (s *Server) handleConfig(w http.ResponseWriter, r *http.Request) {
	cfgPath := filepath.Join(s.dataDir, "config.json")
	switch r.Method {
	case http.MethodGet:
		data, err := os.ReadFile(cfgPath)
		if err != nil {
			writeJSON(w, map[string]interface{}{"port": 8090})
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(data)
	case http.MethodPost:
		var cfg map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&cfg); err != nil {
			http.Error(w, "无效的 JSON", http.StatusBadRequest)
			return
		}
		data, _ := json.MarshalIndent(cfg, "", "  ")
		os.WriteFile(cfgPath, data, 0644)
		writeJSON(w, map[string]string{"status": "ok"})
	default:
		http.Error(w, "不允许的方法", http.StatusMethodNotAllowed)
	}
}

// --- 辅助函数 ---

func writeJSON(w http.ResponseWriter, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

func mustJSON(v interface{}) []byte {
	data, _ := json.Marshal(v)
	return data
}

func sanitizeFilename(name string) string {
	name = strings.ReplaceAll(name, "/", "_")
	name = strings.ReplaceAll(name, "\\", "_")
	name = strings.ReplaceAll(name, "\x00", "")
	name = strings.ReplaceAll(name, "..", "_")
	var b strings.Builder
	for _, r := range name {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '-' || r == '_' {
			b.WriteRune(r)
		}
	}
	result := b.String()
	if result == "" {
		result = "unnamed"
	}
	return result
}

// staticDir 返回 static/ 目录的路径。
// 先相对于可执行文件查找，再相对于当前工作目录查找。
func staticDir() string {
	// 先尝试相对于当前工作目录
	candidates := []string{
		"static",
		"../static",
		"./obs-transition/static",
	}
	for _, c := range candidates {
		if info, err := os.Stat(c); err == nil && info.IsDir() {
			return c
		}
	}
	// 回退到当前目录
	return "static"
}

func getDataDir() string {
	var base string
	switch runtime.GOOS {
	case "windows":
		base = os.Getenv("APPDATA")
		if base == "" {
			base = filepath.Join(os.Getenv("USERPROFILE"), "AppData", "Roaming")
		}
	default:
		base = os.Getenv("XDG_CONFIG_HOME")
		if base == "" {
			home, err := os.UserHomeDir()
			if err != nil {
				home = "."
			}
			base = filepath.Join(home, ".config")
		}
	}
	return filepath.Join(base, "obs-transition")
}

func ensureDir(path string) {
	if err := os.MkdirAll(path, 0755); err != nil {
		log.Printf("警告: 创建目录 %s 失败: %v", path, err)
	}
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// seedDefaultPresets 将内置预设复制到用户数据目录
// 当预设目录为空时（首次运行）执行。
func seedDefaultPresets(dataDir string) {
	presetDir := filepath.Join(dataDir, "presets")
	entries, err := os.ReadDir(presetDir)
	if err != nil || len(entries) > 0 {
		return // 已有预设或发生错误
	}

	// 默认预设
	defaults := []struct {
		name    string
		content string
	}{
		{"平滑淡入淡出.json", `{"name":"平滑淡入淡出","type":"fade","duration":1500,"easing":"easeInOutCubic","backgroundColor":"transparent","offsetX":0,"offsetY":0,"scale":1.0,"rotation":0,"holdDuration":1000,"image":"","overlays":[]}`},
		{"水平开合.json", `{"name":"水平开合","type":"split","duration":1200,"easing":"easeInOutCubic","backgroundColor":"#000000","offsetX":0,"offsetY":0,"scale":1.0,"rotation":0,"direction":"horizontal","mode":"open","imageA":"","imageB":"","overlays":[]}`},
		{"百叶窗.json", `{"name":"百叶窗","type":"blinds","duration":1500,"easing":"easeInOutQuart","backgroundColor":"#000000","offsetX":0,"offsetY":0,"scale":1.0,"rotation":0,"direction":"horizontal","mode":"reveal","stripCount":8,"imageA":"","imageB":"","overlays":[]}`},
		{"图标拼贴填充.json", `{"name":"图标拼贴填充","type":"tile-fill","duration":2000,"easing":"easeOutExpo","backgroundColor":"transparent","offsetX":0,"offsetY":0,"scale":1.0,"rotation":0,"tileSize":60,"gap":8,"fillPattern":"spiral","scaleIn":true,"fadeIn":true,"image":"","overlays":[]}`},
		{"从左滑入.json", `{"name":"从左滑入","type":"slide","duration":1200,"easing":"easeOutCubic","backgroundColor":"transparent","offsetX":0,"offsetY":0,"scale":1.0,"rotation":0,"direction":"left","image":"","overlays":[]}`},
	}

	for _, d := range defaults {
		path := filepath.Join(presetDir, d.name)
		if err := os.WriteFile(path, []byte(d.content), 0644); err != nil {
			log.Printf("警告: 初始化预设 %s 失败: %v", d.name, err)
		}
	}
}

// 确保该文件使用了 json（避免某些文件中导入未使用）。
var _ = fmt.Sprintf("%v", json.Valid([]byte("{}")))
