import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {StockTable} from './StockTable';
afterEach(cleanup);
it('sorts stock names, keeps negative/zero quantities and opens the selected item',()=>{const select=vi.fn();const data={items:[{id:'m',name:'Milk',code:'M',unit:'litre'},{id:'a',name:'Mansarovar',code:'A',unit:'kg'},{id:'i',name:'Indi Milk',code:'I',unit:'kg'}],warehouses:[],stocks:[{item:'m',warehouse:'w',opening:'0',incoming:'0',outgoing:'183500000',closing:'-183500000'}],documents:[],count:0};const view=render(<StockTable data={data} language="en" search="" onSelect={select}/>);const rows=screen.getAllByRole('row').slice(1);expect(rows.map(row=>within(row).getByRole('button').textContent)).toEqual(['Indi Milk','Mansarovar','Milk']);expect(screen.getByText('-183.5')).toHaveClass('negative');fireEvent.click(screen.getByRole('button',{name:'Milk'}));expect(select).toHaveBeenCalledWith('m','Milk');view.rerender(<StockTable data={data} language="en" search="missing" onSelect={select}/>);expect(screen.getByText('No records yet.')).toBeInTheDocument();});

it('separates known and unpriced closing stock, totals the visible records, and edits the selected valuation row',()=>{
 const edit=vi.fn(), onSelect=vi.fn();
 const milk={id:'m',name:'Milk 2',code:'ML',unit:'litre'}, feed={id:'f',name:'Feed 10',code:'',unit:'kg'}, seed={id:'s',name:'Seed',code:'',unit:'kg'};
 const stock=(item:string,warehouse:string,closing:string)=>({item,warehouse,opening:'0',incoming:'0',outgoing:'0',closing});
 const data={items:[milk,feed,seed],warehouses:[],stocks:[stock('m','w1','1000000'),stock('m','w2','2000000'),stock('f','w1','1000000')],documents:[],count:0};
 const valuation=[{id:'m',value:375n,complete:true},{id:'f',value:0n,complete:false}];
 const view=render(<StockTable data={data} language="en" search="" onSelect={onSelect} onEdit={edit} valuation={valuation}/>);
 const milkRow=screen.getByRole('row',{name:/Milk 2/u}), feedRow=screen.getByRole('row',{name:/Feed 10/u}), seedRow=screen.getByRole('row',{name:/Seed/u});
 expect(within(milkRow).getAllByRole('cell').slice(1,4).map(cell=>cell.textContent)).toEqual(['litre','3','₹3.75']);
 expect(within(feedRow).getByText('—')).toBeVisible();
 expect(within(seedRow).getAllByRole('cell')[3]).toHaveTextContent('₹0.00');
 expect(screen.getByRole('alert')).toHaveTextContent('Some stock cost is incomplete');
 fireEvent.click(within(milkRow).getByRole('button',{name:'Edit'}));
 expect(edit).toHaveBeenCalledWith(milk);
 view.rerender(<StockTable data={data} language="bn" search="  ml  " onSelect={onSelect} onEdit={edit} valuation={valuation}/>);
 expect(screen.queryByRole('alert')).toBeNull();
 expect(screen.queryByRole('button',{name:'Feed 10'})).toBeNull();
 expect(screen.getByRole('columnheader',{name:'দেখানো স্টকের মূল্য'})).toBeVisible();
 expect(screen.getByRole('button',{name:'এডিট'})).toBeEnabled();
});
