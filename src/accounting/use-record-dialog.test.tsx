import{cleanup,fireEvent,render,screen}from'@testing-library/react';import{afterEach,expect,it,vi}from'vitest';import{useGuardedRecordDialog,useRecordDialog}from'./use-record-dialog';import{requestBooksBack}from'../books-navigation';
afterEach(cleanup);
it('locks background scroll, consumes Back and restores the previous body state',()=>{document.body.style.overflow='auto';const close=vi.fn();function Dialog(){const ref=useRecordDialog(close);return <dialog ref={ref}><button>Inside</button></dialog>;}const view=render(<Dialog/>);expect(document.body.style.overflow).toBe('hidden');expect(screen.getByRole('dialog')).toHaveAttribute('open');expect(requestBooksBack()).toBe(true);expect(close).toHaveBeenCalledOnce();view.unmount();expect(document.body.style.overflow).toBe('auto');});

it('consumes Back during a correction, then returns through the nested ledger before closing', () => {
    const close = vi.fn(), ledgerBack = vi.fn();
    function Dialog({ nested }: Readonly<{nested: boolean}>) {
        const { dialog, close: guardedClose, setPending } = useGuardedRecordDialog(close, nested ? ledgerBack : undefined);
        return <dialog ref={dialog}>
            <button onClick={() => setPending(true)}>Begin</button>
            <button onClick={() => setPending(false)}>Finish</button>
            <button onClick={guardedClose}>Close</button>
        </dialog>;
    }
    const view = render(<Dialog nested/>);
    fireEvent.click(screen.getByRole('button', {name: 'Begin'}));
    expect(requestBooksBack()).toBe(true);
    fireEvent.click(screen.getByRole('button', {name: 'Close'}));
    expect(ledgerBack).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', {name: 'Finish'}));
    expect(requestBooksBack()).toBe(true);
    expect(ledgerBack).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();

    view.rerender(<Dialog nested={false}/>);
    expect(requestBooksBack()).toBe(true);
    expect(close).toHaveBeenCalledOnce();
});
