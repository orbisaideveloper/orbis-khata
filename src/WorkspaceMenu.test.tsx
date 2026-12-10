import { Capacitor } from '@capacitor/core'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { WorkspaceMenu } from './WorkspaceMenu'
import { TutorialContext,TutorialNote } from './tutorial'
it.each([
 ['bn', 'সহায়তা ও টিউটোরিয়াল'],
 ['hi', 'सहायता और ट्यूटोरियल'],
 ['en', 'Help & Tutorials'],
] as const)('opens the single tutorial control via Help in %s', (language, label) => {
 const open = vi.fn()
 const view = render(<WorkspaceMenu language={language} signedIn onSettings={open} onProfile={vi.fn()} onLogout={vi.fn()}/>)
 try {
   fireEvent.click(view.container.querySelector('summary')!)
   expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
   fireEvent.click(screen.getByRole('button', { name: label }))
   expect(open).toHaveBeenCalledExactlyOnceWith('help')
 } finally { view.unmount() }
})
it('opens the party and item screens from the same menu and closes it',()=>{
 const open=vi.fn()
 const view=render(<WorkspaceMenu language="en" signedIn onProfile={()=>{}} onLogout={()=>{}} onBooks={open}/>)
 fireEvent.click(view.container.querySelector('summary')!)
 fireEvent.click(screen.getByRole('button',{name:'Parties'}))
 expect(open).toHaveBeenCalledWith('parties')
 expect(view.container.querySelector('details')).not.toHaveAttribute('open')
 fireEvent.click(view.container.querySelector('summary')!)
 fireEvent.click(screen.getByRole('button',{name:'Items'}))
 expect(open).toHaveBeenLastCalledWith('items')
 view.unmount()
})
it('keeps language/theme content inside the settings disclosure',()=>{const view=render(<WorkspaceMenu language="en" signedIn onProfile={()=>{}} onLogout={()=>{}} settings={<label>Choose language<select aria-label="Test language"><option>English</option></select></label>}/>);fireEvent.click(view.container.querySelector('summary')!);fireEvent.click(screen.getByText('Settings'));expect(screen.getByLabelText('Test language')).toBeInTheDocument();view.unmount();});

it("shows explanatory text only when tutorial is enabled",()=>{const view=render(<TutorialNote><p>Detailed help</p></TutorialNote>);expect(screen.queryByText("Detailed help")).toBeNull();view.rerender(<TutorialContext.Provider value><TutorialNote><p>Detailed help</p></TutorialNote></TutorialContext.Provider>);expect(screen.getByText("Detailed help")).toBeInTheDocument();view.unmount();});
it('closes on outside touch/pointer and Escape, while preserving inside controls and outside actions',()=>{
 const outside=vi.fn();
 const view=render(<><button onClick={outside}>Outside</button><WorkspaceMenu language="en" signedIn onProfile={()=>{}} onLogout={()=>{}}/></>);
 const menu=view.container.querySelector('details')!,summary=screen.getByLabelText('More options');
 menu.setAttribute('open','');fireEvent.pointerDown(screen.getByRole('button',{name:'Account & profile'}));expect(menu).toHaveAttribute('open');
 fireEvent.keyDown(document,{key:'Enter'});expect(menu).toHaveAttribute('open');fireEvent.pointerDown(screen.getByRole('button',{name:'Outside'}),{pointerType:'touch'});expect(menu).not.toHaveAttribute('open');fireEvent.click(screen.getByRole('button',{name:'Outside'}));expect(outside).toHaveBeenCalledOnce();
 menu.setAttribute('open','');fireEvent.keyDown(document,{key:'Escape'});expect(menu).not.toHaveAttribute('open');expect(summary).toHaveFocus();fireEvent.keyDown(document,{key:'Escape'});fireEvent.pointerDown(document.body);view.unmount();fireEvent.pointerDown(document.body);
});
it('offers production only for the enabled company and closes after navigation',()=>{
 const open=vi.fn();const props={language:'en' as const,signedIn:true,onProfile:()=>{},onLogout:()=>{},onBooks:open};
 const view=render(<WorkspaceMenu {...props}/>);const menu=view.container.querySelector('details')!;menu.setAttribute('open','');expect(screen.queryByRole('button',{name:'Production'})).not.toBeInTheDocument();view.rerender(<WorkspaceMenu {...props} production/>);fireEvent.click(screen.getByRole('button',{name:'Production'}));expect(open).toHaveBeenCalledWith('production');expect(menu).not.toHaveAttribute('open');view.unmount();
});
it('offers main home and appearance without invoking logout',()=>{const home=vi.fn(),appearance=vi.fn(),logout=vi.fn();const view=render(<WorkspaceMenu language="en" signedIn onProfile={()=>{}} onLogout={logout} onMainHome={home} onAppearance={appearance}/>);const details=view.container.querySelector('details')!;details.open=true;fireEvent.click(screen.getByRole('button',{name:'Main home'}));expect(home).toHaveBeenCalledOnce();expect(details).not.toHaveAttribute('open');details.open=true;fireEvent.click(screen.getByRole('button',{name:'Appearance'}));expect(appearance).toHaveBeenCalledOnce();expect(logout).not.toHaveBeenCalled();view.unmount();});

it('shows Android release metadata and distinguishes web builds',()=>{
 vi.stubEnv('VITE_KHATA_ANDROID_RELEASE','1.0.2 (3)')
 const native=vi.spyOn(Capacitor,'isNativePlatform').mockReturnValue(true)
 const view=render(<WorkspaceMenu language="en" signedIn onProfile={()=>{}} onLogout={()=>{}}/>)
 expect(screen.getByText('Version: 1.0.2 (3)')).toBeInTheDocument()
 native.mockReturnValue(false);view.rerender(<WorkspaceMenu language="en" signedIn onProfile={()=>{}} onLogout={()=>{}}/>)
 expect(screen.getByText('Version: Web · local')).toBeInTheDocument()
 view.unmount();native.mockRestore();vi.unstubAllEnvs()
})


it.each([
  ['bn', 'ব্যাকআপ ও রিস্টোর', 'লগআউট'],
  ['hi', 'बैकअप और बहाली', 'लॉग आउट'],
  ['en', 'Backup & Restore', 'Log out'],
] as const)('closes the flat settings menu and dispatches each action in %s', (language, backup, signOut) => {
  const settings = vi.fn()
  const logout = vi.fn()
  const view = render(<WorkspaceMenu language={language} signedIn appMenu onProfile={vi.fn()} onSettings={settings} onLogout={logout}/>)
  try {
    const details = view.container.querySelector('details')!
    details.open = true
    fireEvent.click(screen.getByRole('button', { name: backup }))
    expect(settings).toHaveBeenCalledExactlyOnceWith('drive-backup')
    expect(details).not.toHaveAttribute('open')
    expect(logout).not.toHaveBeenCalled()
    details.open = true
    fireEvent.click(screen.getByRole('button', { name: signOut }))
    expect(logout).toHaveBeenCalledOnce()
    expect(details).not.toHaveAttribute('open')
    expect(settings).toHaveBeenCalledTimes(1)
  } finally {
    view.unmount()
  }
})

it('R7 calls the selected profile and changes the independent demo tutorial preference',()=>{
 const profile=vi.fn(),tutorial=vi.fn(),logout=vi.fn()
 const view=render(<WorkspaceMenu language="en" signedIn demo tutorial={false} onProfile={profile} onTutorial={tutorial} onLogout={logout}/>)
 const details=view.container.querySelector('details')!
 details.open=true
 fireEvent.click(screen.getByRole('checkbox'))
 expect(tutorial).toHaveBeenCalledExactlyOnceWith(true)
 expect(profile).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Account & profile'}))
 expect(profile).toHaveBeenCalledOnce()
 expect(details).not.toHaveAttribute('open')
 expect(logout).not.toHaveBeenCalled()
})
