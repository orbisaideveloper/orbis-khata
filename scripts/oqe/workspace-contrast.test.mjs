import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// Conservative WCAG normal-text ratio for solid foreground/background
// pairs in R8. Rendered/inherited/gradient colors need separate browser review.
const colorPattern='(#[0-9a-f]{6}|#[0-9a-f]{3}|white|black)'
function luminance(color){
 const raw=({white:'#ffffff',black:'#000000'}[color.toLowerCase()]??color).slice(1)
 const hex=raw.length===3?[...raw].map(c=>c+c).join(''):raw
 const linear=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4)
 return 0.2126*linear[0]+0.7152*linear[1]+0.0722*linear[2]
}
function contrast(foreground,background){
 const [a,b]=[luminance(foreground),luminance(background)].sort((x,y)=>x-y)
 return (b+0.05)/(a+0.05)
}
const css=readFileSync('src/workspace-cards.css','utf8')
const explicitPairs=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([,selector,body])=>{
 const color=body.match(new RegExp('(?:^|;)\\s*color\\s*:\\s*'+colorPattern+'\\s*;','i'))
 const background=body.match(new RegExp('(?:^|;)\\s*background(?:-color)?\\s*:\\s*'+colorPattern+'\\s*;','i'))
 return color&&background?[{selector:selector.trim(),foreground:color[1],background:background[1]}]:[]
})
test('R8 solid guide and other explicit foreground/background pairs meet 4.5:1',()=>{
 const required=['.r8-guide-icon','[data-guide-card=daily] .r8-guide-mini','[data-guide-card=lottery] .r8-guide-mini','[data-guide-card=results] .r8-guide-mini']
 for(const suffix of required)assert.ok(explicitPairs.some(p=>p.selector.endsWith(suffix)),'missing expected palette '+suffix)
 const failed=explicitPairs.map(p=>({...p,ratio:contrast(p.foreground,p.background)})).filter(p=>p.ratio<4.5)
 assert.deepEqual(failed,[],'contrast failures')
})
test('contrast threshold distinguishes the two old failing pairs and known good pairs',()=>{
 assert.equal(contrast('#000','#fff'),21)
 assert.ok(contrast('#13874c','#e8f5ee')<4.5)
 assert.ok(contrast('#a47717','#fef7e6')<4.5)
 assert.ok(contrast('#10733f','#e8f5ee')>5)
 assert.ok(contrast('#87620e','#fef7e6')>5)
})
