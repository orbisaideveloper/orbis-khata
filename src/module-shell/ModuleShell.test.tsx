import {act, cleanup,fireEvent,render,screen} from '@testing-library/react'
import {afterEach, expect,it,vi} from 'vitest'
import {ApplicationShell,ShellDialog} from './ModuleShell'

afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})

it('fits a focused editor to a reduced keyboard viewport without treating pinch zoom as keyboard input',()=>{
  const viewport=Object.assign(new EventTarget(),{height:350,scale:1})
  vi.stubGlobal('visualViewport',viewport)
  const v=render(<ApplicationShell page="home" header={<header>Header</header>} bottom={<footer>Footer</footer>} layer={null}>
    <input aria-label="Amount"/>
  </ApplicationShell>)
  const root=v.container.querySelector<HTMLElement>('.module-shell')!
  expect(root.style.getPropertyValue('--ms-viewport')).toBe('')
  const field=screen.getByRole('textbox',{name:'Amount'})
  act(()=>field.focus())
  expect(root.style.getPropertyValue('--ms-viewport')).toBe('350px')
  viewport.scale=1.25
  act(()=>{viewport.dispatchEvent(new Event('resize'))})
  expect(root.style.getPropertyValue('--ms-viewport')).toBe('')
  viewport.scale=1
  act(()=>{viewport.dispatchEvent(new Event('resize'))})
  expect(root.style.getPropertyValue('--ms-viewport')).toBe('350px')
  act(()=>field.blur())
  act(()=>{viewport.dispatchEvent(new Event('resize'))})
  expect(root.style.getPropertyValue('--ms-viewport')).toBe('')
})

it('keeps clicks within the modal open; supports an explicit close, native cancel and backdrop dismissal',()=>{
  const close=vi.fn()
  render(<ShellDialog title="Panel" closeLabel="Close panel" close={close}><p>Body</p></ShellDialog>)
  const dialog=screen.getByRole('dialog')
  fireEvent.click(screen.getByText('Body'))
  expect(close).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'Close panel'}))
  fireEvent(dialog,new Event('cancel',{cancelable:true}))
  fireEvent.click(dialog)
  expect(close).toHaveBeenCalledTimes(3)
})
