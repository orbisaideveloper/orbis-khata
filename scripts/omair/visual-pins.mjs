// Extracted from the immutable owner-approved package, not from the running app.
export const lockedRegistry = {
  path:'baseline/ORBIS-Approved-Design-Registry-V1.md',
  sha256:'65686405985990ffa4e075e99821b7b51be93f22a3875dc56a4ce335ba95d7b6',
}
export const lockedPreview = {
  path:'reference/ORBIS-Integrated-Preview-V1.html',
  sha256:'9e2bebf322a46ac7e425fc9b59859db83a9f8b9406d5a1e2926ed16cbbebd897',
}
export const approvedSnapshots = [
  ['01-home','9c4516ae150d03121a4b85aa4ea2662e5f36b1bfb442e20781c0d59920ffcd17'],
  ['02-menu','8608d218f0c521359351539319b6476148b76a2a92d793d28bb9c0504963a37b'],
  ['03-business','215b86fd17607d7cb322161eaa9ed08f8309cb3716346666367b4ecda4795899'],
  ['04-details','e27a8f23a92b39e52508f4eacba35f7677d4204af30c6de06f9969cab0bb5a58'],
  ['05-receive','4fcf46afb79b24392984e397c034b3150fc42c451b12ff78b439336c0d27e4c7'],
  ['06-payment','7d8b6d168c38a1c50255eaf553145736b125f7eae1557a3908742cbbd2097861'],
  ['07-tablet-business','c9a9d51b96e5926269688097d692c1548158a723794e611905761ef68daa9326'],
].map(([name,sha256],i)=>({
  path:'screenshots/'+name+'.png',sha256,
  width:i===6?1024:390,height:i===6?768:844,
  comparable:false,reason:'Archived reference captures lack an exact browser/font/DPR capture attestation; use the independently pinned HTML for a same-context diagnostic.',
}))

// Tests only explicit Shared shell + Daily Ledger Home requirements in the registry.
// Keep geometric tolerance small and record CSS declarations separately from pixels.
export function lockedGeometryRules(state, info) {
  const findings = []
  const shell = info.shell
  if (!shell || shell.backgroundColor !== 'rgb(255, 255, 255)') findings.push('V1-white-edge-to-edge')
  if (!shell || shell.borderRadius !== '0px' || shell.borderTopWidth !== '0px' ||
      shell.backgroundImage !== 'none' || shell.boxShadow !== 'none') findings.push('V1-no-outer-decoration')
  const [menu, back] = info.headerControls ?? []
  const header = info.header, title = info.headingBounds
  if (!menu || !back || !title || !header || menu.right > title.left+2 || back.left < title.right-2 ||
      Math.abs((header.left+header.right-title.left-title.right)/2)>2 ||
      info.heading?.textAlign !== 'center' || Number(info.heading?.fontWeight)<600) findings.push('V1-centered-bold-title-menu-left-back-right')
  if (info.bottomShortcuts !== 4) findings.push('V1-four-bottom-shortcuts')
  if (state==='home' && info.homeCards !== 3) findings.push('V1-exactly-three-home-cards')
  return findings
}
