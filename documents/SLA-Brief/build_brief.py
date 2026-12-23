from pathlib import Path
import sys
from html import escape
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, LongTable, TableStyle
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.pagesizes import A4

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parents[1]/'user-guides'))
import build_guides as guide

SOURCE=HERE/'CMBank-Project-Brief-for-Lawyer.md'
BASE=HERE/'CMBank-Project-Brief-for-Lawyer'
content=guide.blocks(SOURCE.read_text(encoding='utf-8'))
doc=Document()
section=doc.sections[0]
section.top_margin=Inches(.7);section.bottom_margin=Inches(.7)
section.left_margin=Inches(.75);section.right_margin=Inches(.75)
for name in ['Normal','Body Text','List Bullet','List Number']:
    style=doc.styles[name];style.font.name='Aptos';style.font.size=Pt(10)
    style.paragraph_format.space_after=Pt(6)
    style.paragraph_format.line_spacing=1.12
for name,size in [('Title',25),('Subtitle',13),('Heading 1',15),('Heading 2',12)]:
    doc.styles[name].font.name='Aptos'
    doc.styles[name].font.size=Pt(size)
    doc.styles[name].font.color.rgb=RGBColor.from_string('165C3C')
header=section.header.paragraphs[0];header.text='CMBank  |  Project brief for legal counsel'
header.style=doc.styles['Caption']
footer=section.footer.paragraphs[0];footer.text='22 October 2026  |  Page '
field=OxmlElement('w:fldSimple');field.set(qn('w:instr'),'PAGE');footer._p.append(field)
footer.style=doc.styles['Caption']

body=ParagraphStyle('BriefBody',fontName='Guide',fontSize=9.5,leading=13.8,textColor=guide.INK,spaceAfter=7)
title=ParagraphStyle('BriefTitle',parent=body,fontName='GuideBold',fontSize=25,leading=30,textColor=guide.GREEN,spaceAfter=8)
subtitle=ParagraphStyle('BriefSubtitle',parent=body,fontSize=13,leading=18,textColor=guide.GREEN,spaceAfter=15)
h2=ParagraphStyle('BriefH2',parent=body,fontName='GuideBold',fontSize=14,leading=18,textColor=guide.GREEN,spaceBefore=14,spaceAfter=8,keepWithNext=True)
h3=ParagraphStyle('BriefH3',parent=body,fontName='GuideBold',fontSize=11,leading=15,textColor=guide.GREEN,spaceBefore=10,spaceAfter=6,keepWithNext=True)
item=ParagraphStyle('BriefItem',parent=body,leftIndent=12,firstLineIndent=-10,spaceAfter=4)
cell=ParagraphStyle('BriefCell',parent=body,fontSize=8.5,leading=12,spaceAfter=0)
story=[];first_subtitle=True
for block in content:
    if block[0]=='heading':
        level,text=block[1:]
        if level==1:
            doc.add_paragraph(text,'Title');story.append(Paragraph(escape(text),title))
        elif first_subtitle:
            doc.add_paragraph(text,'Subtitle');story.append(Paragraph(escape(text),subtitle));first_subtitle=False
        else:
            doc.add_heading(text,level=level-1);story.append(Paragraph(escape(text),h2 if level==2 else h3))
    elif block[0]=='table':
        rows=block[1];table=doc.add_table(rows=1, cols=len(rows[0]));table.style='Light Shading Accent 1'
        for i,value in enumerate(rows[0]):table.rows[0].cells[i].text=value
        for row in rows[1:]:
            cells=table.add_row().cells
            for i,value in enumerate(row):cells[i].text=value
        table.rows[0]._tr.get_or_add_trPr().append(OxmlElement('w:tblHeader'))
        for row in table.rows:
            for c in row.cells:
                for p in c.paragraphs:
                    for run in p.runs:run.font.size=Pt(9)
        doc.add_paragraph('')
        t=LongTable([[Paragraph(escape(value),cell) for value in row] for row in rows],colWidths=[155,A4[0]-88-155],repeatRows=1)
        t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#EAF3ED')),('GRID',(0,0),(-1,-1),.4,colors.HexColor('#D5E1D8')),('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7),('LEFTPADDING',(0,0),(-1,-1),8),('RIGHTPADDING',(0,0),(-1,-1),8)]))
        story.extend([t,Spacer(1,8)])
    elif block[0]=='item':
        marker,text=block[1:]
        doc.add_paragraph(text,'List Bullet' if marker=='-' else 'List Number')
        story.append(Paragraph(('•' if marker=='-' else marker)+' '+escape(text),item))
    else:
        doc.add_paragraph(block[1]);story.append(Paragraph(escape(block[1]),body))
doc.save(BASE.with_suffix('.docx'))

def frame(canvas,document):
    canvas.saveState();canvas.setFont('Guide',8);canvas.setFillColor(guide.GREY)
    canvas.drawString(44,A4[1]-26,'CMBANK  |  PROJECT BRIEF FOR LEGAL COUNSEL')
    canvas.setStrokeColor(colors.HexColor('#D5E1D8'));canvas.line(44,35,A4[0]-44,35)
    canvas.drawString(44,23,'22 October 2026');canvas.drawRightString(A4[0]-44,23,f'Page {document.page}');canvas.restoreState()

SimpleDocTemplate(str(BASE.with_suffix('.pdf')),pagesize=A4,leftMargin=44,rightMargin=44,topMargin=46,bottomMargin=48,title='CMBank Application Suite - Project Brief for SLA Preparation',author='CMBank Project').build(story,onFirstPage=frame,onLaterPages=frame)
print('Created editable Word document and PDF.')
