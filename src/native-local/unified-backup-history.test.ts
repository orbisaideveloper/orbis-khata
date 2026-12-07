import {expect,it} from 'vitest'
import {unifiedBackupHistory} from './unified-backup-history'
it('sorts sources together without inferring paired backups or exposing invalid records',()=>{
 const file={id:'same',size:'3',createdTime:'2026-12-04T12:00:00Z'}
 const newer={...file,id:'newer',createdTime:'2026-12-04T12:01:00Z'}
 expect(unifiedBackupHistory([file,file,{...file,id:'bad/other'}],[newer,file,{...file,createdTime:'unknown'}]))
  .toEqual([{source:'daily',file:newer},{source:'daily',file},{source:'financial',file}])
})
