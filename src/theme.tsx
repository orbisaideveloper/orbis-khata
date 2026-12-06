import { useId } from 'react';
import { chooseFont, useFontPreference } from './font-preference';
import {useTheme} from './use-theme';
import type {Language} from './i18n';
import {inLanguage} from './localize';
type Theme='glass'|'blue'|'smart';
function choose(next:Theme){try{localStorage.setItem('orbis.khata.theme.v1',next);}catch{/* Keep controls usable without device storage. */}window.dispatchEvent(new Event('khata-theme'));}
function themeLabel(value:Theme,language:Language){
 if(value==='smart')return inLanguage(language,'নতুন · নীল','नया · नीला','New · blue');
 if(value==='glass')return inLanguage(language,'গ্লাস · সবুজ','ग्लास · हरा','Glass · green');
 return inLanguage(language,'সিম্পল · ব্লু','सरल · नीला','Simple · blue');
}
export function Themes({language}:Readonly<{language:Language}>){const theme=useTheme();return <section className="books-card theme-settings"><h2>{inLanguage(language,'থিমস','थीम','Themes')}</h2><p>{inLanguage(language,'আপনার পছন্দের রং বেছে নিন।','अपना पसंदीदा रंग चुनें।','Choose your preferred appearance.')}</p>{(['glass','blue','smart']as const).map(value=><button type="button" aria-pressed={theme===value} key={value} onClick={()=>choose(value)}>{themeLabel(value,language)}</button>)}<FontSettings language={language}/></section>;}


function FontSettings({ language }: Readonly<{ language: Language }>) {
 const group = useId();
 const font = useFontPreference();
 return <div className="font-settings">
  <fieldset>
   <legend>{inLanguage(language,'ফন্টের ধরন','फ़ॉन्ट शैली','Font style')}</legend>
   {([
    ['lottery-classic', 'Lottery Classic', 'Monospace'],
    ['khata-classic', 'Khata Classic', 'Georgia / Serif'],
    ['orbis-modern', 'ORBIS Modern', 'Sans Serif'],
   ] as const).map(([value, label, type]) => <label key={value} className="font-settings-option">
    <input name={group} type="radio" checked={font === value} onChange={() => chooseFont(value)}/>
    <span>{label}</span><small>{type}</small>
   </label>)}
  </fieldset>
  <p>{inLanguage(language,'ফন্টের নমুনা','फ़ॉन्ट का नमूना','Live font preview')}</p>
  <div className="font-preview" data-font={font ?? 'khata-classic'}>
   <strong>ORBIS Khata Boi</strong>
   <span>{inLanguage(language,'ব্যবহারযোগ্য ব্যালান্স','उपलब्ध शेष','Available balance')}</span>
   <b>₹12,345.67</b>
   <span lang="bn">অরবিস খাতাবই — মোট হিসাব</span>
   <span lang="hi">ऑर्बिस खाता — कुल शेष</span>
  </div>
 </div>;
}
