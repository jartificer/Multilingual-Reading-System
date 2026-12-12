#!/usr/bin/env python3
"""Local helper for multilingual-reading-system.html (Multilingual Reading System).
Run:  python3 reader.py [port]      then open http://localhost:8000
Serves the reader and fetches pages / YouTube captions for it (no CORS limits).
Listens on 127.0.0.1 only; refuses non-public addresses and foreign origins."""
import glob, html, http.client, ipaddress, json, re, shutil, socket, subprocess, sys, tempfile, urllib.request
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
HOSTS = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}
PAGE = Path(__file__).with_name("multilingual-reading-system.html")
MAX = 8 * 1024 * 1024
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

def vetted(host, port):
    """Resolve once; every address must be public. The connection then goes to exactly these addresses,
    so a hostname cannot switch to a private address between the check and the request (DNS rebinding)."""
    out = []
    for ai in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(ai[4][0].split("%")[0]).is_global:
            raise ValueError("refusing to fetch a non-public address")
        out.append((ai[0], ai[4]))
    if not out:
        raise ValueError("could not resolve the host")
    return out

def check(url):
    p = urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValueError("only http(s) URLs are allowed")
    vetted(p.hostname, p.port or (443 if p.scheme == "https" else 80))

def connect_vetted(host, port, timeout):
    err = OSError("could not connect")
    for fam, addr in vetted(host, port):
        sock = socket.socket(fam, socket.SOCK_STREAM)
        sock.settimeout(timeout if isinstance(timeout, (int, float)) else 15)
        try:
            sock.connect(addr)
            return sock
        except OSError as e:
            sock.close()
            err = e
    raise err

class PinnedHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock = connect_vetted(self.host, self.port, self.timeout)

class PinnedHTTPS(http.client.HTTPSConnection):
    def connect(self):
        self.sock = self._context.wrap_socket(connect_vetted(self.host, self.port, self.timeout), server_hostname=self.host)

class PinnedHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(PinnedHTTP, req)

class PinnedHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(PinnedHTTPS, req, context=self._context)

def opener():
    if urllib.request.getproxies():   # behind a proxy the proxy resolves names; keep the pre-check only
        return urllib.request.build_opener(Redirect)
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), Redirect, PinnedHTTPHandler, PinnedHTTPSHandler)

def is_youtube(host):
    return bool(host) and (host == "youtube.com" or host.endswith(".youtube.com"))

class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def fetch(url, headers=None, data=None):
    check(url)
    base = {"User-Agent": UA, "Accept-Language": "en,*;q=0.5"}
    if is_youtube(urlparse(url).hostname):
        base["Cookie"] = "CONSENT=YES+1"   # skips YouTube's consent page; never sent to other sites
    req = urllib.request.Request(url, data=data, headers={**base, **(headers or {})})
    with opener().open(req, timeout=15) as r:
        body = r.read(MAX + 1)
        if len(body) > MAX:
            raise ValueError("page is too large")
        return body, r.headers.get("Content-Type", "text/html")

def ts(x):
    return sum(float(p) * 60 ** i for i, p in enumerate(reversed(x.replace(",", ".").split(":"))))

def cues_json3(raw):
    out = []
    for e in json.loads(raw).get("events", []):
        t = " ".join("".join(s.get("utf8", "") for s in e.get("segs") or []).split())
        if t:
            s = e["tStartMs"] / 1000
            out.append({"s": s, "e": s + e.get("dDurationMs", 0) / 1000, "t": t})
    return out

def cues_vtt(raw):
    out = []
    for b in re.split(r"\n\s*\n", raw.replace("\r", "")):
        l = b.split("\n")
        i = next((k for k, x in enumerate(l) if "-->" in x), None)
        if i is None:
            continue
        m = re.match(r"\s*([\d:.,]+)\s*-->\s*([\d:.,]+)", l[i])
        t = " ".join(re.sub(r"<[^>]+>", "", " ".join(l[i + 1:])).split())
        if m and t:
            out.append({"s": ts(m[1]), "e": ts(m[2]), "t": html.unescape(t)})
    return out

def parse_caps(raw):  # json3, WebVTT or YouTube's XML formats
    raw = (raw.decode("utf-8", "replace") if isinstance(raw, bytes) else raw).strip()
    if not raw:
        raise ValueError("YouTube returned an empty caption track")
    if raw[0] == "{":
        return cues_json3(raw)
    if raw.startswith("WEBVTT"):
        return cues_vtt(raw)
    out = []
    for el in ET.fromstring(raw).iter():
        if el.tag == "text":
            s, d = float(el.get("start", 0)), float(el.get("dur", 0))
        elif el.tag == "p":
            s, d = int(el.get("t", 0)) / 1000, int(el.get("d", 0)) / 1000
        else:
            continue
        t = " ".join(html.unescape("".join(el.itertext())).split())
        if t:
            out.append({"s": s, "e": s + d, "t": t})
    return out

def pick(tracks, want):  # exact language, then same base language, then first
    for k in tracks:
        if want and (k == want or k.startswith(want + "-")):
            return k
    return next(iter(tracks), None)

def via_ytdlp(vid, lang):  # yt-dlp downloads the subtitles itself, which survives YouTube's URL protections
    exe = shutil.which("yt-dlp")
    if not exe:
        raise ValueError("yt-dlp is not installed")
    url = f"https://www.youtube.com/watch?v={vid}"
    info = json.loads(subprocess.run([exe, "--skip-download", "--dump-single-json", "--no-playlist", url],
                                     capture_output=True, text=True, timeout=90, check=True).stdout)
    avail = {k: 1 for src in (info.get("subtitles") or {}, info.get("automatic_captions") or {}) for k in src if k != "live_chat"}
    k = pick(avail, lang or "en")
    if not k:
        raise ValueError("this video has no captions")
    with tempfile.TemporaryDirectory() as d:
        p = subprocess.run([exe, "--skip-download", "--write-subs", "--write-auto-subs", "--sub-langs", k,
                            "--sub-format", "json3/vtt", "--no-playlist", "-o", d + "/v", url],
                           capture_output=True, text=True, timeout=120)
        files = sorted(glob.glob(d + "/v.*"), key=lambda x: not x.endswith(".json3"))
        if not files:
            raise ValueError((p.stderr.strip().splitlines() or ["no subtitle file produced"])[-1][:150])
        return info.get("title", vid), k, parse_caps(open(files[0], encoding="utf-8").read())

def via_innertube(vid, lang):  # the Android client's caption links are not protected like the web ones
    page = fetch(f"https://www.youtube.com/watch?v={vid}")[0].decode("utf-8", "replace")
    key = re.search(r'"INNERTUBE_API_KEY":"([^"]+)"', page)
    body = json.dumps({"context": {"client": {"clientName": "ANDROID", "clientVersion": "20.10.38"}}, "videoId": vid}).encode()
    raw, _ = fetch("https://www.youtube.com/youtubei/v1/player" + (f"?key={key[1]}" if key else ""), data=body,
                   headers={"Content-Type": "application/json", "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)"})
    d = json.loads(raw)
    tracks = {t["languageCode"]: t for t in d["captions"]["playerCaptionsTracklistRenderer"]["captionTracks"]}
    k = pick(tracks, lang or "en")
    return d.get("videoDetails", {}).get("title", vid), k, parse_caps(fetch(tracks[k]["baseUrl"].replace("&fmt=srv3", ""))[0])

def via_page(vid, lang):
    page = fetch(f"https://www.youtube.com/watch?v={vid}")[0].decode("utf-8", "replace")
    m = re.search(r'"captionTracks":(\[.*?\]),"(?:audioTracks|translationLanguages)', page)
    if not m:
        raise ValueError("no caption tracks on the watch page")
    tracks = {t["languageCode"]: t for t in json.loads(m.group(1))}
    k = pick(tracks, lang or "en")
    title = html.unescape((re.search(r"<title>(.*?)(?: - YouTube)?</title>", page) or [0, vid])[1])
    base = tracks[k]["baseUrl"].replace("\\u0026", "&")
    for suffix in ("&fmt=json3", ""):
        try:
            return title, k, parse_caps(fetch(base + suffix)[0])
        except Exception as e:
            err = e
    raise err

def captions(vid, lang):
    errs = []
    for fn in (via_ytdlp, via_innertube, via_page):
        try:
            return fn(vid, lang)
        except Exception as e:
            errs.append(f"{fn.__name__[4:]}: {str(e)[:110]}")
    raise ValueError(" | ".join(errs))

class H(BaseHTTPRequestHandler):
    def send(self, code, body, ctype="text/plain; charset=utf-8", page=False):
        if isinstance(body, str): body = body.encode()
        self.send_response(code); self.send_header("Content-Type", ctype)
        self.send_header("X-Content-Type-Options", "nosniff"); self.send_header("Referrer-Policy", "no-referrer")
        if page:
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'")
            self.send_header("X-Frame-Options", "DENY")
        else:   # fetched pages and API answers are data: never rendered or run on the helper's origin
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(body)

    def allowed(self):  # blocks DNS rebinding and other websites calling the helper
        o = self.headers.get("Origin")
        return (self.headers.get("Host") in HOSTS
                and (not o or o in {f"http://{h}" for h in HOSTS})
                and self.headers.get("Sec-Fetch-Site", "same-origin") in ("same-origin", "none"))

    def do_GET(self):
        if not self.allowed():
            return self.send(403, "forbidden")
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path in ("/", "/index.html"):
                self.send(200, PAGE.read_bytes(), "text/html; charset=utf-8", page=True)
            elif u.path == "/fetch":
                data, ctype = fetch(q.get("url", ""))
                cs = re.search(r"charset=([\w-]+)", ctype or "", re.I)
                self.send(200, data, "text/plain" + (f"; charset={cs[1]}" if cs else ""))
            elif u.path == "/yt":
                if not re.fullmatch(r"[\w-]{11}", q.get("v", "")): raise ValueError("bad video id")
                title, lang, c = captions(q["v"], q.get("lang", ""))
                self.send(200, json.dumps({"title": title, "lang": lang, "cues": c}), "application/json")
            else:
                self.send(404, "not found")
        except Exception as e:
            self.send(502, f"{type(e).__name__}: {e}")

    def log_message(self, *a): pass

if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    print(f"Multilingual Reading System: http://localhost:{PORT}  (Ctrl+C to stop)")
    try: srv.serve_forever()
    except KeyboardInterrupt: pass
