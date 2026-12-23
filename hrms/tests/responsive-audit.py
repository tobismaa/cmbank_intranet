from pathlib import Path
import re,json
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless=True)
 page=b.new_page()
 def route(r):
  u=urlparse(r.request.url)
  if u.hostname!='hrhive.test': return r.abort()
  f=root/unquote(u.path).removeprefix('/hrms/')
  if not f.is_file(): return r.abort()
  if f.suffix=='.html': return r.fulfill(body=re.sub(r'<script\b[^>]*>.*?</script>','',f.read_text(encoding='utf-8'),flags=re.S|re.I),content_type='text/html')
  return r.fulfill(path=str(f))
 page.route('**/*',route)
 files=[*root.glob('*.html'),*root.glob('hr/*.html'),*root.glob('staff/*.html'),*root.glob('admin/*.html')]
 for f in files:
  for width in [360,768,1366,1920]:
   page.set_viewport_size({'width':width,'height':900})
   page.goto('http://hrhive.test/hrms/'+f.relative_to(root).as_posix())
   result=page.evaluate('''() => ({zoom:getComputedStyle(document.body).zoom, viewport:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('main,section,header,.main-content,.dashboard-container,.login-wrapper,.ref-dashboard-wrap,.card,.form-section')].filter(e=>{let r=e.getBoundingClientRect();return r.width>0&&(r.right>innerWidth+2||r.left < -2)&&getComputedStyle(e).position!=='fixed'}).map(e=>({tag:e.tagName,class:e.className}))})''')
   expected_zoom=page.evaluate("innerWidth > 900 && document.body.dataset.appZoom === '85' && !document.body.classList.contains('hr-login-page') ? '0.85' : '1'")
   if result['zoom']!=expected_zoom or result['viewport']>width+2 or result['offenders']: results.append({'file':str(f.relative_to(root)),'width':width,**result})
 b.close()
print(json.dumps({'screens':len(files)*4,'issues':results},indent=2))
(root/'tests/responsive-audit-results.json').write_text(json.dumps(results,indent=2))
