// تصدير تقارير منظم: Excel حقيقي (.xlsx) بتنسيقات وأقسام وإجماليات وإعداد طباعة،
// وحفظ/طباعة عبر جسر أندرويد داخل التطبيق أو تنزيل المتصفح خارجه.
(function(){
const xesc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const colName=n=>{let s='';n++;while(n>0){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=(n-m-1)/26;}return s;};
// CRC32 + ZIP (stored) لبناء ملف xlsx بدون مكتبات خارجية
const CRC=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}
  return buf=>{let c=0xFFFFFFFF;for(let i=0;i<buf.length;i++)c=t[(c^buf[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;};})();
function zipStore(files){
  const enc=new TextEncoder();let offset=0;const chunks=[],central=[];
  const u16=v=>[v&255,(v>>8)&255],u32=v=>[v&255,(v>>8)&255,(v>>16)&255,(v>>24)&255];
  for(const f of files){
    const name=enc.encode(f.name),data=typeof f.data==='string'?enc.encode(f.data):f.data,crc=CRC(data);
    const head=new Uint8Array([].concat(u32(0x04034b50),u16(20),u16(0x0800),u16(0),u16(0),u16(0x21),
      u32(crc),u32(data.length),u32(data.length),u16(name.length),u16(0)));
    chunks.push(head,name,data);
    central.push(new Uint8Array([].concat(u32(0x02014b50),u16(20),u16(20),u16(0x0800),u16(0),u16(0),u16(0x21),
      u32(crc),u32(data.length),u32(data.length),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset))),name);
    offset+=head.length+name.length+data.length;
  }
  let cdSize=0;central.forEach(c=>cdSize+=c.length);
  const end=new Uint8Array([].concat(u32(0x06054b50),u16(0),u16(0),u16(files.length),u16(files.length),
    u32(cdSize),u32(offset),u16(0)));
  const out=new Uint8Array(offset+cdSize+end.length);let p=0;
  chunks.concat(central,[end]).forEach(c=>{out.set(c,p);p+=c.length;});
  return out;
}
// أنماط الخلايا: 0 عادي،1 عنوان،2 فرعي،3 قسم،4 رأس جدول،5 صاحب،6 بيانات،7 إجمالي صاحب،8 إجمالي قسم،9 إجمالي عام،10 رقم،11 رقم إجمالي
const STYLES=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>
<fonts count="6">
<font><sz val="12"/><name val="Calibri"/></font>
<font><b/><sz val="18"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="13"/><color rgb="FF0B3D5C"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><name val="Calibri"/></font>
<font><sz val="11"/><color rgb="FF44586A"/><name val="Calibri"/></font>
</fonts>
<fills count="7">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0B3D5C"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0B7A55"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF3E5C3"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE8F0F5"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFC9A227"/></patternFill></fill>
</fills>
<borders count="2"><border/><border>
<left style="thin"><color rgb="FFB9C9D4"/></left><right style="thin"><color rgb="FFB9C9D4"/></right>
<top style="thin"><color rgb="FFB9C9D4"/></top><bottom style="thin"><color rgb="FFB9C9D4"/></bottom>
</border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="12">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="5" fillId="5" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
const STYLE={logo:0,title:1,sub:2,section:3,header:4,owner:5,data:6,subtotal:7,sectionTotal:8,grand:9};
function logoBytes(logo){
  if(!logo)return null;
  const dataUrl=typeof logo==='string'?logo:logo.dataUrl;
  const m=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl||'');
  if(!m)return null;
  try{
    const bin=atob(m[2].replace(/\s/g,'')),bytes=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
    let w=typeof logo==='object'?Number(logo.width)||0:0,h=typeof logo==='object'?Number(logo.height)||0:0;
    if(!w||!h){w=240;h=80;}
    const scale=Math.min(260/w,84/h,1);
    return {ext:m[1]==='jpeg'?'jpg':'png',mime:'image/'+m[1],bytes,
      cx:Math.round(w*scale*9525),cy:Math.round(h*scale*9525)};
  }catch(e){return null;}
}
function buildXlsx(sheetName,widths,rows,logo){
  const img=logoBytes(logo);
  const ncols=widths.length;let merges=[],body='';
  rows.forEach((r,i)=>{
    const rn=i+1,h=r.style==='logo'?30:r.style==='title'?34:r.style==='header'?36:r.style==='section'?26:22;
    let cells='';
    const cellsArr=r.cells||[r.text??''];
    for(let c=0;c<ncols;c++){
      const v=cellsArr[c];const ref=colName(c)+rn;
      let st=STYLE[r.style]??6;
      if(typeof v==='number'&&!['title','sub','section'].includes(r.style))
        st=(r.style==='subtotal'||r.style==='sectionTotal'||r.style==='grand')?11:10;
      if(v===null||v===undefined||v==='')cells+=`<c r="${ref}" s="${st}"/>`;
      else if(typeof v==='number')cells+=`<c r="${ref}" s="${st}"><v>${v}</v></c>`;
      else cells+=`<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
    }
    if(r.merge)merges.push(`<mergeCell ref="A${rn}:${colName(ncols-1)}${rn}"/>`);
    body+=`<row r="${rn}" ht="${h}" customHeight="1">${cells}</row>`;
  });
  const cols=widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('');
  const sheet=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="22"/><cols>${cols}</cols>
<sheetData>${body}</sheetData>
${merges.length?`<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>`:''}
<printOptions horizontalCentered="1"/>
<pageMargins left="0.35" right="0.35" top="0.5" bottom="0.5" header="0.25" footer="0.25"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddFooter><C>&amp;P / &amp;N</C></oddFooter></headerFooter>
${img?'<drawing r:id="rId1"/>':''}
</worksheet>`;
  const files=[
    {name:'[Content_Types].xml',data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
${img?`<Default Extension="${img.ext}" ContentType="${img.mime}"/>
<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`:''}
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`},
    {name:'_rels/.rels',data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`},
    {name:'xl/workbook.xml',data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView/></bookViews>
<sheets><sheet name="${xesc(sheetName.slice(0,31))}" sheetId="1" r:id="rId1"/></sheets>
<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${xesc(sheetName.slice(0,31))}'!$1:$${Math.max(1,rows.findIndex(r=>r.style==='header')+1)}</definedName></definedNames>
</workbook>`},
    {name:'xl/_rels/workbook.xml.rels',data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`},
    {name:'xl/styles.xml',data:STYLES},
    {name:'xl/worksheets/sheet1.xml',data:sheet}
  ];
  if(img){
    files.push(
      {name:'xl/worksheets/_rels/sheet1.xml.rels',data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
</Relationships>`},
      {name:'xl/drawings/drawing1.xml',data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from>
<xdr:ext cx="${img.cx}" cy="${img.cy}"/>
<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Company Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${img.cx}" cy="${img.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>
<xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`},
      {name:'xl/drawings/_rels/drawing1.xml.rels',data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.${img.ext}"/>
</Relationships>`},
      {name:'xl/media/logo.'+img.ext,data:img.bytes}
    );
  }
  return zipStore(files);
}
function saveBytes(filename,mime,bytes){
  if(window.AndroidBridge&&AndroidBridge.saveFile){
    let bin='';const CH=0x8000;
    for(let i=0;i<bytes.length;i+=CH)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));
    AndroidBridge.saveFile(filename,mime,btoa(bin));return true;
  }
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([bytes],{type:mime}));
  a.download=filename;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);return true;
}
window.ReportExport={
  xlsx(filename,sheetName,widths,rows,logo){
    const bytes=buildXlsx(sheetName,widths,rows,logo);
    return saveBytes(filename,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',bytes);
  },
  pdfOrPrint(reportElId){
    document.body.classList.add('printing');
    document.querySelectorAll('.print-target').forEach(e=>e.classList.remove('print-target'));
    const el=document.getElementById(reportElId);if(el)el.classList.add('print-target');
    const done=()=>document.body.classList.remove('printing');
    if(window.AndroidBridge&&AndroidBridge.printPage){AndroidBridge.printPage();setTimeout(done,1500);}
    else{window.addEventListener('afterprint',done,{once:true});window.print();setTimeout(done,1500);}
  },
  saveText(filename,mime,text){return saveBytes(filename,mime,new TextEncoder().encode(text));},
  csv(filename,rows){
    const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
    const text='\uFEFF'+rows.map(r=>r.map(q).join(',')).join('\r\n');
    return saveBytes(filename,'text/csv;charset=utf-8',new TextEncoder().encode(text));
  },
  _buildXlsx:buildXlsx
};
})();
