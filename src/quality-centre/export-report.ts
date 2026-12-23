import { isNativeApp } from '../native/platform'
export async function exportQualityReport(report:string){
  if(typeof report!=='string'||!report.length||report.length>2_500_000)throw new Error('QA_REPORT_SIZE_INVALID')
  const {id}=JSON.parse(report)
  if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(id))throw new Error('QA_REPORT_ID_INVALID')
  const file=new File([report],'Orbis-Khata-QA-'+id+'.json',{type:'application/json'})
  if(isNativeApp()){
    const {shareFile}=await import('../native/share-file')
    await shareFile(file,'Orbis Khata QA report')
    return
  }
  const url=URL.createObjectURL(file)
  const anchor=document.createElement('a')
  anchor.href=url;anchor.download=file.name;anchor.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
