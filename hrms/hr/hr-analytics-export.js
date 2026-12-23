/* Local PowerPoint/PDF downloads of a captured, filtered analytics report. */
(function () {
    'use strict';
    const dialog=document.getElementById('hrAnalytics');
    if(!dialog)return;
    const W=1600,H=900,M=56,BOTTOM=806;
    const measure=document.createElement('canvas').getContext('2d');
    const scripts=new Map();
    let exporting=false;
    function loadScript(name){
        if(scripts.has(name))return scripts.get(name);
        const promise=new Promise((resolve,reject)=>{
            const script=document.createElement('script');
            const timer=setTimeout(()=>{script.remove();scripts.delete(name);reject(new Error('Export tools could not load. Please try again.'));},20000);
            script.src=new URL('../js/vendor/'+name,document.baseURI).href;
            script.onload=()=>{clearTimeout(timer);resolve();};
            script.onerror=()=>{clearTimeout(timer);script.remove();scripts.delete(name);reject(new Error('Export tools could not load. Please try again.'));};
            document.head.appendChild(script);
        });
        scripts.set(name,promise);return promise;
    }
    function wrap(value,width,size=22,bold=false){
        measure.font=`${bold?'700':'400'} ${size}px Arial`;
        const output=[];
        for(const paragraph of String(value??'').split(/\r?\n/)){
            let line='';
            for(const word of paragraph.split(/\s+/)){
                if(measure.measureText((line?line+' ':'')+word).width<=width){line+=(line?' ':'')+word;continue;}
                if(line){output.push(line);line='';}
                for(const char of word){if(line&&measure.measureText(line+char).width>width){output.push(line);line='';}line+=char;}
            }
            output.push(line);
        }
        return output;
    }
    function text(page,value,x,y,w,size=22,color='263E31',bold=false){
        const lines=Array.isArray(value)?value:wrap(value,w,size,bold);
        const height=lines.length*size*1.3+6;
        page.blocks.push({type:'text',lines,x,y,w,h:height,size,color,bold});return height;
    }
    function rect(page,x,y,w,h,fill){page.blocks.push({type:'rect',x,y,w,h,fill});}
    function frame(snapshot,title){
        const page={blocks:[]};rect(page,0,0,W,H,'F6F7F1');rect(page,0,0,W,132,'FFFEFA');
        text(page,title,M,28,W-M*2,32,'263E31',true);
        const metadata=`${snapshot.from} to ${snapshot.to} | ${snapshot.department} | ${snapshot.staff}`;
        text(page,metadata,M,82,W-M*2,18,'61734F');
        page.title=title;return page;
    }
    async function imageFrom(source){const image=new Image();image.src=source;await image.decode();return image;}
    async function chartPng(svg){
        const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
        root.setAttribute('xmlns','http://www.w3.org/2000/svg');root.setAttribute('width','1000');root.setAttribute('height','540');
        root.querySelectorAll('text').forEach(node=>node.setAttribute('style','font-family:Arial,sans-serif;fill:#61734f;font-size:11px;'+(node.getAttribute('style')||'')));
        const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)],{type:'image/svg+xml'}));
        try{const image=await imageFrom(url);const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=540;const ctx=canvas.getContext('2d');ctx.fillStyle='#fffefa';ctx.fillRect(0,0,1000,540);ctx.drawImage(image,0,0,1000,540);return canvas.toDataURL('image/png');}
        finally{URL.revokeObjectURL(url);}
    }
    function addParagraphs(pages,snapshot,title,paragraphs,startPage,startY){
        let page=startPage,y=startY;
        for(const paragraph of paragraphs){
            const lines=wrap(paragraph,W-M*2,21);
            while(lines.length){
                const capacity=Math.floor((BOTTOM-y)/28);
                if(capacity<1){page=frame(snapshot,title+' (continued)');pages.push(page);y=164;continue;}
                const part=lines.splice(0,capacity);y+=text(page,part,M,y,W-M*2,21,'61734F')+16;
            }
        }
    }
    function tablePages(pages,snapshot,section,table){
        const columns=table.headers.length;
        if(!columns||!table.rows.length){const page=frame(snapshot,section+' - '+table.title);pages.push(page);text(page,table.empty||'No records for these filters.',M,180,W-M*2);return;}
        const colW=(W-M*2)/columns,size=20,lineH=26;
        let page,y;
        function next(){page=frame(snapshot,section+' - '+table.title);pages.push(page);y=156;const heads=table.headers.map(value=>wrap(value,colW-24,size,true));const height=Math.max(...heads.map(lines=>lines.length))*lineH+20;rect(page,M,y,W-M*2,height,'275F43');heads.forEach((lines,i)=>text(page,lines,M+i*colW+12,y+10,colW-24,size,'FFFFFF',true));y+=height;}
        next();
        table.rows.forEach((row,index)=>{
            const cells=Array.from({length:columns},(_,i)=>wrap(row[i]??'',colW-24,size));
            let offset=0,total=Math.max(...cells.map(lines=>lines.length));
            while(offset<total){
                let capacity=Math.floor((BOTTOM-y-20)/lineH);
                if(capacity<1){next();capacity=Math.floor((BOTTOM-y-20)/lineH);}
                if(offset===0&&total<=20&&total>capacity){next();capacity=Math.floor((BOTTOM-y-20)/lineH);}
                const take=Math.min(total-offset,capacity),height=take*lineH+20;
                rect(page,M,y,W-M*2,height,index%2?'F0F4E9':'FFFEFA');
                cells.forEach((lines,i)=>text(page,lines.slice(offset,offset+take),M+i*colW+12,y+10,colW-24,size));
                y+=height;offset+=take;
                if(offset<total)next();
            }
        });
    }
    async function buildPages(snapshot){
        const pages=[];
        for(const section of snapshot.sections){
            const overview=frame(snapshot,section.title);pages.push(overview);
            const cards=section.cards,cardW=(W-M*2-Math.max(0,cards.length-1)*20)/Math.max(1,cards.length);
            cards.forEach((card,i)=>{const x=M+i*(cardW+20);rect(overview,x,174,cardW,226,'FFFEFA');text(overview,card.label,x+20,194,cardW-40,22,'61734F');text(overview,card.value,x+20,254,cardW-40,34,'275F43',true);text(overview,card.comparison,x+20,324,cardW-40,18,'61734F');});
            addParagraphs(pages,snapshot,section.title,[snapshot.comparison,...section.notes],overview,cards.length?446:180);
            for(const chart of section.charts){
                const page=frame(snapshot,section.title+' - '+chart.title);pages.push(page);
                if(chart.svg){page.blocks.push({type:'image',data:await chartPng(chart.svg),x:250,y:156,w:1100,h:594});if(chart.legend)addParagraphs(pages,snapshot,chart.title,[chart.legend],page,752);}
                else text(page,chart.description||'No chart data for these filters.',M,190,W-M*2);
            }
            section.tables.forEach(table=>tablePages(pages,snapshot,section.title,table));
        }
        pages.forEach((page,index)=>text(page,`${snapshot.organization} | ${index+1} / ${pages.length}`,M,854,W-M*2,16,'718064'));
        return pages;
    }
    async function powerpoint(pages,fileName){
        await loadScript('pptxgenjs-4.0.1.bundle.js');
        const pptx=new window.PptxGenJS();pptx.layout='LAYOUT_WIDE';pptx.author='HR Analytics';pptx.subject='Filtered HR analytics';pptx.title='HR Analytics';pptx.company='HR';pptx.lang='en-NG';
        for(const page of pages){
            const slide=pptx.addSlide();
            for(const block of page.blocks){
                const box={x:block.x/120,y:block.y/120,w:block.w/120,h:block.h/120};
                if(block.type==='rect')slide.addShape(pptx.ShapeType.rect,{...box,line:{color:block.fill,transparency:100},fill:{color:block.fill}});
                if(block.type==='text')slide.addText(block.lines.join('\n'),{...box,fontFace:'Arial',fontSize:block.size*.6,bold:block.bold,color:block.color,margin:0,breakLine:false,paraSpaceAfterPt:0,valign:'top',fit:'shrink'});
                if(block.type==='image')slide.addImage({...box,data:block.data});
            }
        }
        await pptx.writeFile({fileName:fileName+'.pptx'});
    }
    async function pdf(pages,fileName){
        await loadScript('jspdf-4.2.1.umd.min.js');
        const pdf=new window.jspdf.jsPDF({orientation:'landscape',unit:'pt',format:[960,540],compress:true});
        pdf.setProperties({title:'HR Analytics',subject:'Filtered HR analytics'});
        const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;const ctx=canvas.getContext('2d');
        for(let i=0;i<pages.length;i++){
            ctx.clearRect(0,0,W,H);
            for(const block of pages[i].blocks){
                if(block.type==='rect'){ctx.fillStyle='#'+block.fill;ctx.fillRect(block.x,block.y,block.w,block.h);}
                if(block.type==='text'){ctx.font=`${block.bold?'700':'400'} ${block.size}px Arial`;ctx.fillStyle='#'+block.color;ctx.textBaseline='top';block.lines.forEach((line,index)=>ctx.fillText(line,block.x,block.y+index*block.size*1.3));}
                if(block.type==='image')ctx.drawImage(await imageFrom(block.data),block.x,block.y,block.w,block.h);
            }
            if(i)pdf.addPage([960,540],'landscape');
            pdf.addImage(canvas.toDataURL('image/png'),'PNG',0,0,960,540,undefined,'FAST');
        }
        pdf.save(fileName+'.pdf');
    }
    async function exportReport(format){
        if(exporting)return;
        const buttons=[...dialog.querySelectorAll('[data-ha-export]')],status=document.getElementById('haStatus');
        let snapshot;
        try{
            snapshot=window.HRAnalyticsExportSource.capture(document.getElementById('haExportScope').value);
            exporting=true;buttons.forEach(button=>{button.dataset.exporting='true';button.disabled=true;});
            status.textContent='Preparing '+(format==='pptx'?'PowerPoint':'PDF')+' export...';
            const pages=await buildPages(snapshot);
            const section=snapshot.sections.length>1?'all-sections':snapshot.sections[0].title.toLowerCase().replace(/[^a-z0-9]+/g,'-');
            const filename=`HR-Analytics-${section}-${snapshot.from}-to-${snapshot.to}`;
            if(format==='pptx')await powerpoint(pages,filename);else await pdf(pages,filename);
            status.textContent='Export downloaded. '+snapshot.comparison;
        }catch(error){status.textContent=error.message||'Export failed. Please try again.';}
        finally{exporting=false;buttons.forEach(button=>{delete button.dataset.exporting;button.disabled=false;});}
    }
    dialog.querySelectorAll('[data-ha-export]').forEach(button=>button.addEventListener('click',()=>exportReport(button.dataset.haExport)));
    window.HRAnalyticsExport={buildPages};
})();
