// A real OOXML .xlsx workbook, with inline text cells (never Excel formulas).
// ZIP uses the STORE method so no compressor/CDN is required for Excel exports.
(function(){
 'use strict';
 const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const enc=new TextEncoder();
 function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
 function zip(files){const chunks=[],central=[];let offset=0,centralSize=0;
  for(const[name,text]of Object.entries(files)){const filename=enc.encode(name),data=enc.encode(text),crc=crc32(data),header=new Uint8Array(30+filename.length),h=new DataView(header.buffer);
   h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint16(12,33,true);h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,filename.length,true);header.set(filename,30);
   const entry=new Uint8Array(46+filename.length),d=new DataView(entry.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,filename.length,true);d.setUint32(42,offset,true);entry.set(filename,46);
   chunks.push(header,data);central.push(entry);offset+=header.length+data.length;centralSize+=entry.length;
  }
  const end=new Uint8Array(22),d=new DataView(end.buffer);d.setUint32(0,0x06054b50,true);d.setUint16(8,central.length,true);d.setUint16(10,central.length,true);d.setUint32(12,centralSize,true);d.setUint32(16,offset,true);
  const result=new Uint8Array(offset+centralSize+22);let at=0;for(const part of [...chunks,...central,end]){result.set(part,at);at+=part.length;}return result;
 }

 const columns=['S/N','Majina matatu','Index number','Registration number','Simu','Allocation SIMS haipo','Disbursement ada haipo','Disbursement BOOM haipo','Hali','Jinsia M/F','TRANSFER — Mkopo haujahama','CONTINUOUS — Hana allocation mwaka huu','Aina ya taarifa','Batch','Kumbukumbu','Toleo'];
 function grid(rows){return rows.map((r,i)=>[String(i+1),r.full_name,r.index_number,r.registration_number,r.phone,r.missing_sims_allocation?'Ndiyo':'Hapana',r.missing_tuition_disbursement?'Ndiyo':'Hapana',r.missing_boom_disbursement?'Ndiyo':'Hapana',r.missing_continuing_allocation||r.missing_transfer||r.missing_sims_allocation||r.missing_tuition_disbursement||r.missing_boom_disbursement?'Ina changamoto':'Zimetatuliwa',r.gender||'',r.missing_transfer?'Ndiyo':'Hapana',r.missing_continuing_allocation?'Ndiyo':'Hapana',({new:'Usajili mpya',correction:'Marekebisho',registry:'Rejista'})[r.entry_kind]||'Rejista',r.batch_label||'',r.reference||'',String(r.edit_version||1)]);}
 function workbook(sheets){
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const files={
   '_rels/.rels':'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
  };
  files['[Content_Types].xml']='<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+['/xl/workbook.xml',...sheets.map((_,i)=>'/xl/worksheets/sheet'+(i+1)+'.xml')].map((p,i)=>'<Override PartName="'+p+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+(i===0?'sheet.main':'worksheet')+'+xml"/>').join('')+'</Types>';
  files['xl/workbook.xml']='<?xml version="1.0"?><workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>';
  files['xl/_rels/workbook.xml.rels']='<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>';
  sheets.forEach((sheet,i)=>{const data=[columns,...grid(sheet.rows)];const body=data.map((r,k)=>'<row r="'+(k+1)+'">'+r.map((value,j)=>'<c r="'+String.fromCharCode(65+j)+(k+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>').join('')+'</row>').join('');
   files['xl/worksheets/sheet'+(i+1)+'.xml']='<?xml version="1.0"?><worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="7" customWidth="1"/><col min="2" max="2" width="38" customWidth="1"/><col min="3" max="4" width="28" customWidth="1"/><col min="5" max="5" width="18" customWidth="1"/><col min="6" max="16" width="27" customWidth="1"/></cols><sheetData>'+body+'</sheetData><autoFilter ref="A1:P'+data.length+'"/></worksheet>';
  });return zip(files);
 }
 function all(rows){return workbook([{name:'Wote',rows},{name:'SIMS',rows:rows.filter(r=>r.missing_sims_allocation)},{name:'Ada',rows:rows.filter(r=>r.missing_tuition_disbursement)},{name:'BOOM',rows:rows.filter(r=>r.missing_boom_disbursement)},{name:'TRANSFER',rows:rows.filter(r=>r.missing_transfer)},{name:'CONTINUOUS',rows:rows.filter(r=>r.missing_continuing_allocation)}]);}
 window.RucusoLoanChallengeExcel={workbook,all,grid};
})();
