import {expect,it,vi} from 'vitest';
import {allPages,assertReportRevision} from './report-pages';
it('keeps each page on the same committed company revision',async()=>{
 const first={count:51,revision:'7',entries:['a']},load=vi.fn(async()=>({count:51,revision:'7',entries:['b']}));
 expect((await allPages(first,'entries',load)).entries).toEqual(['a','b']);expect(first.entries).toEqual(['a']);
 await expect(allPages(first,'entries',async()=>({...first,revision:'8'}))).rejects.toThrow('REPORT_CHANGED_RETRY');
 await expect(allPages(first,'entries',async()=>({...first,count:52}))).rejects.toThrow('REPORT_CHANGED_RETRY');
});
it('rejects mixed concurrent report families but preserves explicit legacy compatibility',()=>{
 expect(()=>assertReportRevision({revision:'7'},{revision:'8'})).toThrow('REPORT_CHANGED_RETRY');
 expect(()=>assertReportRevision({},{revision:'7'})).toThrow('REPORT_CHANGED_RETRY');
 expect(()=>assertReportRevision({revision:'7'},{})).toThrow('REPORT_CHANGED_RETRY');
 expect(()=>assertReportRevision({},{})).not.toThrow();expect(()=>assertReportRevision({revision:'7'},{revision:'7'})).not.toThrow();
});


it('never returns a partial report or starts more pages after the owning query ends', async () => {
 const first = {count:151,revision:'x',entries:['first']};
 let finish!: (page: typeof first) => void;
 let active = true;
 const pending = new Promise<typeof first>(resolve => { finish = resolve; });
 const load = vi.fn<(offset:number)=>Promise<typeof first>>()
  .mockReturnValueOnce(pending).mockResolvedValue({...first,entries:['more']});
 const result = allPages(first,'entries',load,()=>active);
 active = false;
 finish({...first,entries:['middle']});
 await expect(result).rejects.toThrow('REPORT_READ_CANCELLED');
 expect(load.mock.calls).toEqual([[50]]);
 expect(first.entries).toEqual(['first']);
});
