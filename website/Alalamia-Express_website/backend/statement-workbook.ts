import {crc32} from 'node:zlib'

function archive(files:Record<string,string>){
 const blocks:Buffer[]=[],directory:Buffer[]=[]
 let offset=0
 for(const [name,data] of Object.entries(files)){
  const filename=Buffer.from(name),content=Buffer.from(data),checksum=crc32(content)
  const header=Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50)
  header.writeUInt16LE(20,4)
  header.writeUInt32LE(checksum,14)
  header.writeUInt32LE(content.length,18)
  header.writeUInt32LE(content.length,22)
  header.writeUInt16LE(filename.length,26)
  blocks.push(header,filename,content)

  const entry=Buffer.alloc(46)
  entry.writeUInt32LE(0x02014b50)
  entry.writeUInt16LE(20,4)
  entry.writeUInt16LE(20,6)
  entry.writeUInt32LE(checksum,16)
  entry.writeUInt32LE(content.length,20)
  entry.writeUInt32LE(content.length,24)
  entry.writeUInt16LE(filename.length,28)
  entry.writeUInt32LE(offset,42)
  directory.push(entry,filename)
  offset+=header.length+filename.length+content.length
 }
 const footer=Buffer.alloc(22),count=Object.keys(files).length
 footer.writeUInt32LE(0x06054b50)
 footer.writeUInt16LE(count,8)
 footer.writeUInt16LE(count,10)
 footer.writeUInt32LE(directory.reduce((total,block)=>total+block.length,0),12)
 footer.writeUInt32LE(offset,16)
 return Buffer.concat([...blocks,...directory,footer])
}

const sheetNamespace='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const relationshipNamespace='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageNamespace='http://schemas.openxmlformats.org/package/2006/relationships'
const escapeText=(text:string)=>Array.from(text).filter(char=>char.charCodeAt(0)>=32||['\t','\r','\n'].includes(char)).join('')
 .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')

export function statementWorkbook(rows:readonly (readonly (string|number)[])[]){
 const rowXml=rows.map((row,index)=>'<row r="'+(index+1)+'">'+row.map((value,column)=>{
  const cell=String.fromCharCode(65+column)+(index+1)
  return typeof value==='number'?'<c r="'+cell+'"><v>'+value+'</v></c>'
   :'<c r="'+cell+'" t="inlineStr"><is><t xml:space="preserve">'+escapeText(value)+'</t></is></c>'
 }).join('')+'</row>').join('')
 const sheet='<worksheet xmlns="'+sheetNamespace+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="26" customWidth="1"/><col min="2" max="2" width="46" customWidth="1"/><col min="3" max="5" width="24" customWidth="1"/></cols><sheetData>'+rowXml+'</sheetData></worksheet>'
 return archive({
  '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels':'<Relationships xmlns="'+packageNamespace+'"><Relationship Id="rId1" Type="'+relationshipNamespace+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':'<workbook xmlns="'+sheetNamespace+'" xmlns:r="'+relationshipNamespace+'"><sheets><sheet name="Statement" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+packageNamespace+'"><Relationship Id="rId1" Type="'+relationshipNamespace+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':sheet
 })
}
