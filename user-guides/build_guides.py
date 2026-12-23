"""Build separate, printable user guides from the Markdown sources in this folder."""
from pathlib import Path
import re
import base64
from html import escape
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, PageTemplate, Frame, Paragraph,
    Spacer, PageBreak, LongTable, TableStyle, KeepTogether, Image)
from reportlab.platypus.tableofcontents import TableOfContents

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
GREEN = colors.HexColor('#165c3c')
INK = colors.HexColor('#233c30')
GREY = colors.HexColor('#687a6e')
for name, filename in [('Guide','arial.ttf'),('GuideBold','arialbd.ttf')]:
    pdfmetrics.registerFont(TTFont(name, 'C:/Windows/Fonts/' + filename))
pdfmetrics.registerFontFamily('Guide', normal='Guide', bold='GuideBold', italic='Guide', boldItalic='GuideBold')

def inline(text, html=False):
    text = escape(text)
    text = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', text)
    text = re.sub(r'`(.+?)`', (r'<code>\1</code>' if html else r'<font color="#216c43">\1</font>'), text)
    return text

def blocks(source):
    lines = source.splitlines(); result=[]; i=0
    while i < len(lines):
        line=lines[i].strip()
        if not line: i+=1; continue
        heading=re.match(r'^(#{1,3}) (.+)$',line)
        if heading: result.append(('heading',len(heading[1]),heading[2]));i+=1;continue
        if line.startswith('|') and i+1<len(lines) and re.match(r'^\|[\s:|\-]+\|$',lines[i+1].strip()):
            rows=[[cell.strip() for cell in line.strip('|').split('|')]];i+=2
            while i<len(lines) and lines[i].strip().startswith('|'):
                rows.append([cell.strip() for cell in lines[i].strip().strip('|').split('|')]);i+=1
            result.append(('table',rows));continue
        if re.match(r'^(?:\d+\.|-) ',line):
            match=re.match(r'^(\d+\.|-) (.*)$',line)
            result.append(('item',match[1],match[2]));i+=1;continue
        if line.startswith('> '): result.append(('note',line[2:]));i+=1;continue
        paragraph=[line];i+=1
        while i<len(lines) and lines[i].strip() and not re.match(r'^(?:#{1,3} |\| |\d+\. |- |> )',lines[i].strip()):
            paragraph.append(lines[i].strip());i+=1
        result.append(('paragraph',' '.join(paragraph)))
    return result

styles=getSampleStyleSheet()
styles.add(ParagraphStyle('BodyGuide',fontName='Guide',fontSize=10,leading=15,textColor=INK,spaceAfter=8))
styles.add(ParagraphStyle('GuideH2',fontName='GuideBold',fontSize=18,leading=23,textColor=GREEN,spaceBefore=16,spaceAfter=10,keepWithNext=True))
styles.add(ParagraphStyle('GuideH3',fontName='GuideBold',fontSize=12,leading=16,textColor=GREEN,spaceBefore=11,spaceAfter=6,keepWithNext=True))
styles.add(ParagraphStyle('GuideItem',parent=styles['BodyGuide'],leftIndent=17,firstLineIndent=-15,spaceAfter=5))
styles.add(ParagraphStyle('GuideNote',parent=styles['BodyGuide'],backColor=colors.HexColor('#edf5ef'),borderPadding=9,spaceBefore=8,spaceAfter=12))
styles.add(ParagraphStyle('GuideCell',parent=styles['BodyGuide'],fontSize=8.5,leading=12,spaceAfter=0,wordWrap='CJK'))
styles.add(ParagraphStyle('GuideCover',fontName='GuideBold',fontSize=32,leading=39,textColor=GREEN,spaceAfter=20))

class GuidePDF(BaseDocTemplate):
    def __init__(self,path,title,**kwargs):
        super().__init__(str(path),pagesize=A4,leftMargin=44,rightMargin=44,topMargin=49,bottomMargin=48,title=title,author='CMBank',**kwargs)
        self.guide_title=title
        self.addPageTemplates(PageTemplate('guide',[Frame(self.leftMargin,self.bottomMargin,self.width,self.height,id='content',leftPadding=0,rightPadding=0,topPadding=0,bottomPadding=0)],onPage=self.page_frame))
    def page_frame(self,canvas,doc):
        canvas.saveState()
        canvas.setStrokeColor(colors.HexColor('#d9e6dd'));canvas.line(44,35,A4[0]-44,35)
        canvas.setFont('Guide',8);canvas.setFillColor(GREY)
        canvas.drawString(44,23,'CMBank | '+self.guide_title)
        canvas.drawRightString(A4[0]-44,23,str(doc.page))
        if doc.page>1:
            canvas.drawString(44,A4[1]-28,'USER GUIDE  •  22 OCTOBER 2026')
        canvas.restoreState()
    def afterFlowable(self,flowable):
        if isinstance(flowable,Paragraph) and hasattr(flowable,'guide_anchor'):
            self.canv.bookmarkPage(flowable.guide_anchor)
            self.canv.addOutlineEntry(flowable.getPlainText(),flowable.guide_anchor,flowable.guide_level,False)
            if flowable.guide_level == 0:
                self.notify('TOCEntry',(0,flowable.getPlainText(),self.page,flowable.guide_anchor))

CSS='''
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:#f3f6f4;color:#233c30;font:15px/1.7 Aptos,"Segoe UI",Arial,sans-serif}a{color:#17663f}nav{position:fixed;left:0;top:0;bottom:0;width:270px;padding:24px;overflow:auto;border-right:1px solid #dce7df;background:#fff}nav strong{display:block;color:#165c3c;margin-bottom:16px}nav a{display:block;text-decoration:none;font-size:13px;line-height:1.5;padding:6px 0}main{max-width:1080px;margin:0 auto 0 290px;padding:40px 52px;background:#fff;min-height:100vh}.cover{padding:30px 0 36px;border-bottom:3px solid #165c3c;margin-bottom:32px}.cover img{width:76px;height:76px;object-fit:contain}.eyebrow{text-transform:uppercase;letter-spacing:.12em;font-size:11px;color:#688171}h1{font-size:36px;line-height:1.2;color:#165c3c;max-width:760px}h2{margin-top:38px;padding-top:12px;color:#165c3c;font-size:25px;border-top:1px solid #dbe7de;scroll-margin-top:15px}h3{font-size:18px;color:#285d3d;margin:25px 0 9px}p{margin:0 0 12px}.step{display:flex;align-items:baseline;gap:10px;margin:6px 0}.marker{min-width:20px;color:#28734a;font-weight:600}.step p{margin:0}table{border-collapse:collapse;width:100%;margin:18px 0;font-size:13px}th,td{padding:10px 12px;text-align:left;border:1px solid #dce6df;vertical-align:top;overflow-wrap:anywhere}th{background:#eaf3ed;color:#215437}tbody tr:nth-child(even){background:#f8fbf9}blockquote{margin:18px 0;padding:14px 18px;background:#edf5ef;border-left:4px solid #27734b}code{background:#edf3ef;padding:2px 4px;border-radius:3px;font-size:.9em}.print{float:right;border:1px solid #bed4c5;padding:8px 12px;background:#fff;color:#165c3c;border-radius:7px;cursor:pointer}@media(max-width:950px){nav{position:static;width:auto;max-height:260px;border-bottom:1px solid #ddd}main{margin:0;padding:24px}h1{font-size:28px}}@media print{@page{size:A4;margin:18mm}nav,.print{display:none}body{background:white;font-size:10pt}main{margin:0;padding:0;max-width:none}h2{break-before:auto}h2,h3{break-after:avoid}tr{break-inside:avoid}.cover{break-after:page}a{color:inherit;text-decoration:none}table{font-size:8.5pt}}
'''

def build(path):
    source=path.read_text(encoding='utf-8'); content=blocks(source)
    title=next(item[2] for item in content if item[0]=='heading' and item[1]==1)
    short={'EVOUCHER':'E-Voucher','HRMS':'CMBank HRIS','ASSET-MANAGER':'Asset Manager','FMS':'File Management System'}[path.stem.replace('-USER-GUIDE','')]
    doc=GuidePDF(path.with_name(path.stem+'-SIMPLE.pdf'),short)
    story=[Spacer(1,35)]
    if (ROOT/'logo.png').exists():
        story += [Image(str(ROOT/'logo.png'),width=74,height=74,hAlign='LEFT'),Spacer(1,28)]
    story += [Paragraph('CMBANK • USER OPERATIONS',styles['GuideH3']),Paragraph(inline(title),styles['GuideCover']),Paragraph('Edition 1.0 • 22 October 2026',styles['BodyGuide']),Paragraph('Short steps for everyday tasks.',styles['BodyGuide']),Spacer(1,26),Paragraph('Use the actions available to your role. Recent changes appear on the hosted app after publication.',styles['GuideNote']),PageBreak(),Paragraph('Contents',styles['GuideH2'])]
    toc=TableOfContents();toc.levelStyles=[ParagraphStyle('TOC0',fontName='Guide',fontSize=10,leading=14,spaceBefore=5),ParagraphStyle('TOC1',fontName='Guide',fontSize=9,leading=12,leftIndent=14,spaceBefore=2)]
    story += [toc,PageBreak()]
    html_parts=[];links=[];anchor=0
    for block in content:
        kind=block[0]
        if kind=='heading':
            level,text=block[1:]
            if level==1:continue
            anchor+=1;key=f'section-{anchor}'
            paragraph=Paragraph(inline(text),styles['GuideH2' if level==2 else 'GuideH3'])
            paragraph.guide_anchor=key;paragraph.guide_level=level-2
            story.append(paragraph)
            html_parts.append(f'<h{level} id="{key}">{inline(text,True)}</h{level}>')
            if level==2:links.append(f'<a href="#{key}">{escape(text)}</a>')
        elif kind=='table':
            rows=block[1];cols=len(rows[0]);widths=[doc.width/cols]*cols
            if cols==2:widths=[doc.width*.32,doc.width*.68]
            table=LongTable([[Paragraph(inline(cell),styles['GuideCell']) for cell in row] for row in rows],colWidths=widths,repeatRows=1,hAlign='LEFT')
            table.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#eaf3ed')),('GRID',(0,0),(-1,-1),.4,colors.HexColor('#d8e4dc')),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),8),('RIGHTPADDING',(0,0),(-1,-1),8),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f8fbf9')])]))
            story += [table,Spacer(1,10)]
            html_parts.append('<table><thead><tr>'+''.join('<th>'+inline(cell,True)+'</th>' for cell in rows[0])+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+inline(cell,True)+'</td>' for cell in row)+'</tr>' for row in rows[1:])+'</tbody></table>')
        elif kind=='item':
            marker='•' if block[1]=='-' else block[1]
            story.append(Paragraph(escape(marker)+' '+inline(block[2]),styles['GuideItem']))
            html_parts.append(f'<div class="step"><span class="marker">{escape(marker)}</span><p>{inline(block[2],True)}</p></div>')
        else:
            text=block[1]
            if text.startswith('Edition 1.0'):continue
            story.append(Paragraph(inline(text),styles['GuideNote' if kind=='note' else 'BodyGuide']))
            html_parts.append(('<blockquote>' if kind=='note' else '<p>')+inline(text,True)+('</blockquote>' if kind=='note' else '</p>'))
    doc.multiBuild(story)
    logo='data:image/png;base64,'+base64.b64encode((ROOT/'logo.png').read_bytes()).decode()
    page=f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{escape(title)}</title><style>{CSS}</style></head><body><nav aria-label="Guide contents"><strong>{escape(short)}<br>User guide</strong>{"".join(links)}</nav><main><button class="print" onclick="window.print()">Print / Save PDF</button><header class="cover"><img src="{logo}" alt="CMBank"><p class="eyebrow">User operations • 22 October 2026</p><h1>{escape(title)}</h1><p>Edition 1.0</p><p>Use the actions available to your role. Recent changes appear after publication.</p></header>{"".join(html_parts)}</main></body></html>'
    path.with_suffix('.html').write_text(page,encoding='utf-8')
    print(f'{path.stem}: PDF and standalone HTML built')

if __name__=='__main__':
    for path in HERE.glob('*-USER-GUIDE.md'):build(path)
