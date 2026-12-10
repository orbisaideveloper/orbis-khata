import {cleanup,render,screen,within,fireEvent} from '@testing-library/react';
import {afterEach,expect,it} from 'vitest';
import {ProfitSummary} from './ProfitSummary';
import {businessReport,type ReportData} from './business-report';
import {TutorialContext} from '../tutorial';
const date='2026-10-30';
function result(){
 const data:ReportData={trade:{entries:[],parties:[],balances:{},ledger_balances:{},count:0,as_of:date},expenses:{entries:[],categories:[],bills:[],balances:{},count:0},inventory:{items:[],warehouses:[],stocks:[],documents:[],count:0}};
 return {...businessReport(data,date,date),sales:8000n,cost:4000n,expense:1000n,profit:3000n,purchases:10000n,tradeSurplus:-3000n,cashChange:-1000n};
}
afterEach(cleanup);
it('keeps purchase comparison and cash separate from costed profit with Production off',()=>{
 render(<TutorialContext.Provider value={true}><ProfitSummary result={result()} language="en" productionEnabled={false}/></TutorialContext.Provider>);
 expect(screen.getByText(/Normal accounts/)).toBeVisible();expect(screen.queryByRole('region',{name:'Production cost'})).toBeNull();
 expect(screen.getByText('Net profit / loss').closest('div')).toHaveTextContent('₹30.00');
 expect(screen.getByRole('region',{name:'Simple purchase/sales comparison'})).toHaveTextContent('−₹30.00');expect(screen.getByText(/Turning Production off preserves/)).toBeVisible();
});
it('explains cumulative input/output valuation without deducting purchases twice',()=>{
 const r=result();r.production={inputCost:4000n,outputQuantity:'4000000',unitCost:1000n,product:'Curd',unit:'kg',complete:true,hasHistory:true,asOf:date};
 render(<TutorialContext.Provider value={true}><ProfitSummary result={r} language="en" productionEnabled={true}/></TutorialContext.Provider>);
 const production=screen.getByRole('region',{name:'Production cost'});expect(production).toHaveTextContent('Curd');expect(production).toHaveTextContent('Cumulative through: '+date);expect(within(production).getByText('Consumed input cost').closest('div')).toHaveTextContent('₹40.00');expect(within(production).getByText('Produced output').closest('div')).toHaveTextContent('4 kg');expect(within(production).getByText('Cost per unit').closest('div')).toHaveTextContent('₹10.00');expect(production).toHaveTextContent('deducted once');
});
it('shows a clearly provisional amount while unknown costs remain',()=>{
 const r=result();r.complete=false;r.missing=['Milk'];r.uncosted=1;r.profit=-1000n;r.tradeSurplus=100n;r.production={...r.production,hasHistory:true,complete:false,unitCost:null};
 render(<TutorialContext.Provider value={false}><ProfitSummary result={r} language="en" productionEnabled={true}/></TutorialContext.Provider>);
 expect(screen.getByText('Net profit / loss').closest('div')).toHaveTextContent('−₹10.00');expect(screen.getByText(/Provisional/)).toBeVisible();expect(screen.getByRole('status')).toHaveTextContent('Milk');expect(screen.getByRole('status')).toHaveTextContent('Sales without item costs: 1');expect(screen.getByRole('status')).toHaveTextContent('not final profit');expect(screen.getByRole('region',{name:'Production cost'})).toHaveTextContent('Incomplete');expect(screen.queryByText(/Profit includes credit sales/)).toBeNull();expect(screen.getByRole('region',{name:'Simple purchase/sales comparison'})).toHaveTextContent('₹1.00');
});
it('shows an empty production history and an unavailable setting explicitly',()=>{
 const {rerender}=render(<ProfitSummary result={result()} language="en" productionEnabled={true}/>);expect(screen.getByText(/No production inputs/)).toBeVisible();
 rerender(<ProfitSummary result={result()} language="en" productionEnabled={null}/>);expect(screen.getByText(/Production setting unavailable/)).toBeVisible();expect(screen.queryByRole('region',{name:'Production cost'})).toBeNull();
});
it.each(['bn','hi'] as const)('renders localized incomplete diagnostics in %s',language=>{
 const r=result();r.complete=false;r.uncosted=0;r.production={...r.production,complete:true,hasHistory:true,unitCost:null};
 render(<ProfitSummary result={r} language={language} productionEnabled={true}/>);expect(screen.getByRole('status')).toBeVisible();expect(screen.getAllByText(language==='bn'?'অসম্পূর্ণ':'अपूर्ण')).toHaveLength(1);
});
it('shows negative stock, separately valued assets and production in progress',()=>{
 const r=result();r.complete=false;r.stockComplete=false;r.stockValue=6000n;r.workInProgress=2000n;
 r.closingStock=[{id:'feed',name:'Feed',unit:'kg',quantity:'1000000',value:6000n,complete:true},{id:'milk',name:'Milk',unit:'litre',quantity:'-500000',value:0n,complete:false}];
 const {container}=render(<ProfitSummary result={r} language="en" productionEnabled={false}/>);
 const assets=container.querySelector('.profit-inventory')!;
 expect(assets.querySelector('summary')).toHaveTextContent('₹80.00');expect(assets).toHaveTextContent('known value');
 expect(screen.getByText(/Negative stock:/)).toHaveTextContent('Milk -0.5 litre');
 expect(assets).toHaveTextContent('Work in progress');expect(assets).toHaveTextContent('₹20.00');
});
it.each(['bn','en','hi'] as const)('hides optional teaching but retains essential warnings with Tutorial off (%s)',language=>{
 const r=result();r.complete=false;r.missing=['Milk'];r.closingStock=[{id:'milk',name:'Milk',unit:'litre',quantity:'-1000000',value:0n,complete:false}];
 const view=render(<TutorialContext.Provider value={false}><ProfitSummary result={r} language={language} productionEnabled={true}/></TutorialContext.Provider>);
 expect(screen.getByRole('status')).toHaveTextContent('Milk');expect(view.container.querySelector('.report-warning')).toBeInTheDocument();
 expect(view.container.querySelector('.profit-simple p')).toBeNull();expect(view.container.querySelector('.profit-inventory > p')).toBeNull();
 view.rerender(<TutorialContext.Provider value={true}><ProfitSummary result={r} language={language} productionEnabled={true}/></TutorialContext.Provider>);
 expect(view.container.querySelector('.profit-simple p')).not.toBeNull();expect(view.container.querySelector('.profit-inventory > p')).not.toBeNull();
});

it('R7 opens the asset breakdown without relabelling closing stock as cash or profit',()=>{
 const data=result()
 data.stockValue=6000n
 data.workInProgress=2000n
 const {container}=render(<ProfitSummary result={data} language="en" productionEnabled={false}/>)
 const summary=container.querySelector('.profit-inventory summary')!
 expect(summary.closest('details')).not.toHaveAttribute('open')
 fireEvent.click(summary)
 expect(summary.closest('details')).toHaveAttribute('open')
 expect(summary).toHaveTextContent('₹80.00')
 expect(screen.getByText('Net profit / loss').closest('div')).toHaveTextContent('₹30.00')
 fireEvent.click(summary)
 expect(summary.closest('details')).not.toHaveAttribute('open')
})
