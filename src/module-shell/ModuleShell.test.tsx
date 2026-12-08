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

it('keeps clicks within the modal open; delegates backdrop dismissal to the dialog and handles its native cancel event',()=>{
  const close=vi.fn()
  render(<ShellDialog title="Panel" closeLabel="Close panel" close={close}><p>Body</p></ShellDialog>)
  const dialog=screen.getByRole('dialog')
  fireEvent.click(screen.getByText('Body'))
  expect(close).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'Close panel'}))
  fireEvent(dialog,new Event('cancel',{cancelable:true}))
  expect(dialog).toHaveAttribute('closedby','any')
  expect(close).toHaveBeenCalledTimes(2)
})

it('sets the native light-dismiss policy before opening a supported dialog',()=>{
  const policies: Array<string | null> = []
  const showModal = vi.fn(function (this: HTMLDialogElement) {
    policies.push(this.getAttribute('closedby'))
    this.setAttribute('open','')
  })
  const descriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable:true, value:showModal })
  try {
    render(<ShellDialog title="Native panel" closeLabel="Close panel" close={vi.fn()}><p>Body</p></ShellDialog>)
    expect(screen.getByRole('dialog',{name:'Native panel'})).toBeVisible()
    expect(policies).toEqual(['any'])
  } finally {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', descriptor)
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  }
})
