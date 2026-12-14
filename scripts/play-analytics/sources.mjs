import { isPlayBucket } from './bucket.mjs'
/* Play non-financial reports only. Do not print, persist or return raw API bodies.
 * https://support.google.com/googleplay/android-developer/answer/6135870/download-and-export-monthly-reports
 * https://developers.google.com/play/developer/reporting/reference/rest
 */
const PACKAGE = 'com.orbisaideveloper.khata';
const TZ = 'America/Los_Angeles';
const GCS = 'https://storage.googleapis.com/storage/v1/b/';
const VITALS = 'https://playdeveloperreporting.googleapis.com/v1beta1/apps/';
const ENCODINGS = ['utf-8','utf-16le','utf-16be'];
const dayFormatter = new Intl.DateTimeFormat('en-CA', {timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'});
const REQUEST_FAILURES = new Set(['DENIED','AUTH_FAILED','NOT_FOUND','TEMPORARY','API_ERROR','INVALID_RESPONSE','LIMIT_REACHED']);
const BULK_BYTES = 4 * 1024 * 1024;
const VITALS_BYTES = 512 * 1024;
const MAX_ROWS = 20000;
const MAX_PAGES = 4;
const RATING_COLS = {'Daily Average Rating':'dailyAverageRating','Total Average Rating':'totalAverageRating'};
const INSTALL_COLS = {
  'Current Device Installs':'currentDeviceInstalls','Installs on active devices':'installsOnActiveDevices',
  'Daily Device Installs':'dailyDeviceInstalls','Daily Device Uninstalls':'dailyDeviceUninstalls',
  'Daily Device Upgrades':'dailyDeviceUpgrades','Current User Installs':'currentUserInstalls',
  'Total User Installs':'totalUserInstalls','Daily User Installs':'dailyUserInstalls','Daily User Uninstalls':'dailyUserUninstalls',
};
const STORE_COLS = {
  'Store listing acquisitions':'storeListingAcquisitions','Store listing visitors':'storeListingVisitors',
  'Store listing conversion rate':'storeListingConversionRate',
};
const CRASH_COLS = {'Daily Crashes':'dailyCrashes','Daily ANRs':'dailyAnrs'};
const dateString = x => x.toISOString().slice(0,10);
const offsetDay = (s,n) => dateString(new Date(Date.parse(s+'T00:00:00Z') + n * 86400000));
function validDate(s) {
  const stamp = typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/u.test(s) ? Date.parse(s+'T00:00:00Z') : NaN;
  return Number.isFinite(stamp) && dateString(new Date(stamp)) === s;
}
function dateFromGoogle(x) {
  if (!x || ![x.year,x.month,x.day].every(Number.isInteger)) return null;
  if ([x.hours,x.minutes,x.seconds,x.nanos].some(v=>v!==undefined && v!==0)) return null;
  const s = [String(x.year).padStart(4,'0'),String(x.month).padStart(2,'0'),String(x.day).padStart(2,'0')].join('-');
  return validDate(s) ? s : null;
}
function dateToGoogle(s) {
  const [year,month,day] = s.split('-').map(Number);
  return {year,month,day,timeZone:{id:TZ}};
}
function isRecord(v) {return typeof v==='object' && v!==null && !Array.isArray(v);}
function failure(r) {return REQUEST_FAILURES.has(r?.status) ? r.status : 'INVALID_RESPONSE';}
function numeric(input, kind) {
  if (typeof input !== 'number' && (typeof input!=='string' || !/^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(input.trim()))) return null;
  const n = Number(input);
  if (!Number.isFinite(n) || n<0 || n>Number.MAX_SAFE_INTEGER) return null;
  if (kind==='count' && !Number.isSafeInteger(n)) return null;
  if (kind==='rating' && (n<1 || n>5)) return null;
  if (kind==='rate' && n>1) return null;
  return n;
}
function country(v) {
  const k=typeof v==='string' ? v.trim() : '';
  return /^(?:[A-Z]{2}|ZZ|Other|Unknown)$/u.test(k) ? k : null;
}
function version(v) {
  const n=numeric(v,'count');
  return n!==null && n<=2100000000 ? n : null;
}
function output(base,status,rows=[],details={}) { return {...base,...details,status,rows}; }
function classify(rows) {
  if (!rows.length) return 'NO_DATA';
  return rows.every(row=>Object.values(row.metrics).every(n=>n===0)) ? 'ZERO' : 'OK';
}
function csvText(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength>BULK_BYTES) throw new Error('Invalid CSV size');
  const enc = bytes[0]===0xff && bytes[1]===0xfe ? ENCODINGS[1] :
    bytes[0]===0xfe && bytes[1]===0xff ? ENCODINGS[2] : ENCODINGS[0];
  return new TextDecoder(enc,{fatal:true}).decode(bytes);
}
function parseCsv(s) {
  const rows=[];
  let row=[],field='',state='start';
  const cell=()=>{row.push(field);field='';state='start';if(row.length>128) throw Error('CSV columns');};
  const line=()=>{cell();if(row.some(v=>v!=='')) rows.push(row);row=[];if(rows.length>MAX_ROWS)throw Error('CSV rows');};
  for(let i=0;i<s.length;i++){
    const ch=s[i];
    if (ch==='\0') throw Error('Invalid CSV characters');
    if (state==='inside') {
      if(ch==='"'){
        if(s[i+1]==='"'){field+='"';i++;}
        else state='closed';
      } else field+=ch;
    } else if(ch===',') cell();
    else if(ch==='\n'||ch==='\r'){line();if(ch==='\r'&&s[i+1]==='\n')i++;}
    else if(ch==='"'&&state==='start') state='inside';
    else {
      if(state==='closed'||ch==='"') throw Error('Malformed CSV field');
      state='plain';field+=ch;
    }
  }
  if(state==='inside') throw Error('Truncated CSV quote');
  if(row.length||field!==''||state==='closed') line();
  return rows;
}
function csvObjects(bytes) {
  const [first,...rows]=parseCsv(csvText(bytes));
  if (!first) return null;
  const headers=first.map(x=>x.trim().toLowerCase());
  if (new Set(headers).size!==headers.length || rows.some(r=>r.length!==headers.length)) throw Error('Malformed CSV rows');
  return {headers,rows};
}
function columnIndex(headers,names) {return names.map(k=>headers.indexOf(k.toLowerCase())).find(n=>n>=0)??-1;}
function bulkRows(bytes,spec,month,today) {
  const csv=csvObjects(bytes);
  if(!csv) throw Error('Missing CSV headers');
  const pkg = columnIndex(csv.headers,['Package Name']);
  const date=columnIndex(csv.headers,spec.review ? ['Review Submit Date and Time']:['Date']);
  const dim=spec.dimension ? columnIndex(csv.headers,spec.dimension==='countryCode'?['Country','Country/region','Country / region']:['App Version Code']) : -1;
  const cols=Object.entries(spec.columns).map(([label,key])=>[columnIndex(csv.headers,[label]),key]).filter(([i])=>i>=0);
  if(pkg<0||date<0||(spec.dimension&&dim<0)||!cols.length) throw Error('Missing CSV columns');
  const rows=new Map();
  for(const cells of csv.rows) {
    if(cells[pkg]!==PACKAGE) throw Error('Unexpected package');
    const rawDate=cells[date];
    const d=spec.review && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u.test(rawDate) && Number.isFinite(Date.parse(rawDate)) ? rawDate.slice(0,10):rawDate;
    if(!validDate(d)||d.slice(0,7)!==month||d>today) throw Error('Unexpected CSV date');
    if(spec.review) {
      const stars=numeric(cells[cols[0][0]],'count');
      if (stars===null||stars<1||stars>5) throw Error('Invalid review star rating');
      // Never retain any free-form content, device, link, or identity from a review.
      if(!rows.has(d))rows.set(d,{date:d,metrics:{stars1:0,stars2:0,stars3:0,stars4:0,stars5:0}});
      rows.get(d).metrics['stars'+stars]++;
      continue;
    }
    const v=spec.dimension==='countryCode'?country(cells[dim]):spec.dimension==='versionCode'?version(cells[dim]):undefined;
    if(spec.dimension&&v===null) throw Error('Invalid CSV dimension');
    const metrics={};
    for(const [i,k] of cols) {
      if(cells[i].trim()==='') continue; // blank is not a measured zero
      const n=numeric(cells[i],spec.ratings?'rating':k==='storeListingConversionRate'?'rate':'count');
      if(n===null) throw Error('Invalid CSV metric');
      metrics[k]=n;
    }
    const id=JSON.stringify([d,v]);
    if(rows.has(id)) throw Error('Duplicate CSV dimension/date');
    rows.set(id,{date:d,...(spec.dimension?{[spec.dimension]:v}:{}),metrics});
  }
  return [...rows.values()].filter(r=>Object.keys(r.metrics).length>0).sort((a,b)=>a.date.localeCompare(b.date));
}
const BULK = [
  {id:'installsByCountry',section:'stats/installs',prefix:'installs',suffix:'country',columns:INSTALL_COLS,dimension:'countryCode'},
  {id:'installsByVersion',section:'stats/installs',prefix:'installs',suffix:'app_version',columns:INSTALL_COLS,dimension:'versionCode'},
  {id:'storeAcquisitionByCountry',section:'stats/store_performance',prefix:'store_performance',suffix:'country',columns:STORE_COLS,dimension:'countryCode'},
  {id:'ratingsByCountry',section:'stats/ratings',prefix:'ratings',suffix:'country',columns:RATING_COLS,dimension:'countryCode',ratings:true},
  {id:'ratingsByVersion',section:'stats/ratings',prefix:'ratings',suffix:'app_version',columns:RATING_COLS,dimension:'versionCode',ratings:true},
  {id:'crashAndAnrCountsByVersion',section:'stats/crashes',prefix:'crashes',suffix:'app_version',columns:CRASH_COLS,dimension:'versionCode'},
  {id:'reviewStarCounts',section:'reviews',prefix:'reviews',columns:{'Star Rating':'stars'},review:true},
];
async function bulk(request,bucket,spec,month,today) {
  const base={id:spec.id,source:'PLAY_GCS_BULK',month,
    dateBasis:spec.review?'UTC':'PLAY_REPORT_DATE',
    ...(spec.dimension?{dimension:spec.dimension}:{})};
  if(!bucket)return output(base,'NOT_CONFIGURED');
  const tag=month.replace('-','');
  const path=spec.section+'/'+spec.prefix+'_'+PACKAGE+'_'+tag+(spec.suffix?'_'+spec.suffix:'')+'.csv';
  const uri=GCS+encodeURIComponent(bucket)+'/o/'+encodeURIComponent(path)+'?alt=media';
  const r=await request(uri,{format:'bytes',maxBytes:BULK_BYTES});
  const affectedByLag = offsetDay(today,-7).slice(0,7)<=month;
  if (r?.status!=='OK') return output(base,failure(r),[],{providerLagPossible:affectedByLag&&r?.status==='NOT_FOUND'});
  try {
    const rows=bulkRows(r.data,spec,month,today);
    const status=classify(rows);
    return output(base,status==='NO_DATA'&&affectedByLag?'DELAYED':status,rows,{
      latestObservedDate:rows.at(-1)?.date??null,
      providerLagPossible:affectedByLag&&(!rows.length||rows.at(-1).date<today),
    });
  } catch { return output(base,'INVALID_RESPONSE'); }
}
const byRate=(...rates)=>rates.flatMap(rate=>[rate,rate+'7dUserWeighted',rate+'28dUserWeighted']);
const SETS = [
  ['crashRateMetricSet',byRate('crashRate','userPerceivedCrashRate'),['versionCode','countryCode']],
  ['anrRateMetricSet',byRate('anrRate','userPerceivedAnrRate'),['versionCode','countryCode']],
  ['slowStartRateMetricSet',byRate('slowStartRate'),['versionCode']],
  ['slowRenderingRateMetricSet',byRate('slowRenderingRate20Fps','slowRenderingRate30Fps'),[]],
  ['excessiveWakeupRateMetricSet',byRate('excessiveWakeupRate'),[]],
  ['stuckBackgroundWakelockRateMetricSet',byRate('stuckBgWakelockRate'),[]],
  ['lmkRateMetricSet',byRate('userPerceivedLmkRate'),[]],
  ['errorCountMetricSet',['errorReportCount'],[]],
  ['anonRssAndSwapMemoryUsageMetricSet',['anonRssAndSwapMemoryUsageP50'],[]],
  ['bitmapMemoryUsageMetricSet',['bitmapMemoryUsageP50'],[]],
];
function errorReportType(value) {
  return ['APPLICATION_NOT_RESPONDING','CRASH','ERROR_TYPE_UNSPECIFIED'].includes(value)?value:null;
}
function vitalsRows(data, dates, metricNames, dimension) {
  if(!isRecord(data)||('rows' in data && !Array.isArray(data.rows))) throw Error('Invalid query response');
  const records=[];
  for(const row of data.rows??[]) {
    const d=dateFromGoogle(row?.startTime);
    if(!d||d<dates.startDate||d>=dates.endDateExclusive||!Array.isArray(row.metrics)||row.aggregationPeriod&&row.aggregationPeriod!=='DAILY')
      throw Error('Invalid query row');
    let dim;
    if(dimension){
      if(!Array.isArray(row.dimensions)||row.dimensions.length!==1||row.dimensions[0]?.dimension!==dimension)throw Error('Invalid dimension');
      const value=row.dimensions[0];
      dim=dimension==='reportType'?errorReportType(value.stringValue):
        dimension==='countryCode'?country(value.stringValue):version(value.int64Value);
      if(dim===null)throw Error('Invalid dimension value');
    } else if(row.dimensions?.length)throw Error('Unexpected dimension');
    const metrics={};
    for(const value of row.metrics){
      const key=value?.metric;
      if(!metricNames.includes(key)||Object.hasOwn(metrics,key))throw Error('Unexpected metric');
      const n=numeric(value.decimalValue?.value??value.int64Value,
        key==='distinctUsers'||key==='errorReportCount'?'count':key.endsWith('MemoryUsageP50')?'decimal':'rate');
      if(n===null)throw Error('Invalid metric');
      metrics[key]=n;
    }
    if(Object.keys(metrics).length)records.push({date:d,...(dimension?{[dimension]:dim}:{}),metrics});
  }
  return records;
}
async function queryVitals(request,root,base,dates,metrics,dimension) {
  const all=[];
  const seen=new Set();
  let pageToken;
  const requestBody={timelineSpec:{aggregationPeriod:'DAILY',
    startTime:dateToGoogle(dates.startDate),endTime:dateToGoogle(dates.endDateExclusive)},
    dimensions:dimension?[dimension]:[],metrics,pageSize:500};
  const keys=new Set();
  for(let page=0;page<MAX_PAGES;page++){
    const r=await request(root+':query',{method:'POST',retry:true,
      body:{...requestBody,...(pageToken?{pageToken}:{})},format:'json',maxBytes:VITALS_BYTES});
    if(r?.status!=='OK')return output(base,all.length?'PARTIAL':failure(r),all,{...dates,...(all.length?{cause:failure(r)}:{})});
    try {
      const rows=vitalsRows(r.data,dates,metrics,dimension);
      if(rows.length>500)throw Error('Too many response rows');
      for(const row of rows){
        const key=JSON.stringify([row.date, row[dimension]]);
        if(keys.has(key))throw Error('Duplicate query row');
        keys.add(key);
      }
      all.push(...rows);
      pageToken=r.data.nextPageToken;
      if(pageToken===undefined||pageToken==='')return output(base,classify(all),all,dates);
      if(typeof pageToken!=='string'||pageToken.length>2048||seen.has(pageToken))throw Error('Invalid pagination');
      seen.add(pageToken);
    } catch {return output(base,'INVALID_RESPONSE',[],dates);}
  }
  return output(base,'LIMIT_REACHED',all,dates);
}
async function collectVitals(request,[name,metrics,dimensions],today) {
  const route=VITALS+PACKAGE+'/'+name;
  // The error count query requires reportType even when no other breakdown is wanted.
  const slices=(name==='errorCountMetricSet'?['reportType']:[null,...dimensions]).map(dimension=>({
    id:dimension&&dimension!=='reportType'?name+'By'+dimension[0].toUpperCase()+dimension.slice(1):name,
    source:'PLAY_DEVELOPER_REPORTING',metricSet:name,dateBasis:TZ,...(dimension?{dimension}:{})
  }));
  const meta=await request(route,{format:'json',maxBytes:VITALS_BYTES});
  if(meta?.status!=='OK')return slices.map(s=>output(s,failure(meta)));
  if(!isRecord(meta.data) || (meta.data.name && meta.data.name!=='apps/'+PACKAGE+'/'+name))return slices.map(s=>output(s,'INVALID_RESPONSE'));
  const list=meta.data.freshnessInfo?.freshnesses;
  if(list!==undefined&&!Array.isArray(list))return slices.map(s=>output(s,'INVALID_RESPONSE'));
  const daily=list?.find(x=>x?.aggregationPeriod==='DAILY')?.latestEndTime;
  const end=dateFromGoogle(daily);
  if(!end)return slices.map(s=>output(s,daily?'INVALID_RESPONSE':'DELAYED'));
  if((daily.timeZone?.id&&daily.timeZone.id!==TZ)||end>today)return slices.map(s=>output(s,'INVALID_RESPONSE'));
  const dates={startDate:offsetDay(end,-28),endDateExclusive:end,providerLagPossible:end<today};
  const out=[];
  for(const s of slices) out.push(await queryVitals(request,route,s,dates,[...metrics,'distinctUsers'],s.dimension));
  return out;
}
async function bounded(tasks) {
  const results=new Array(tasks.length);
  let next=0;
  await Promise.all(Array.from({length:3},async()=>{
    while(next<tasks.length){const i=next++;results[i]=await tasks[i]();}
  }));
  return results.flat();
}
export async function collectSources({request,bucket,now=new Date()}) {
  if(typeof request!=='function'||!(now instanceof Date)||!Number.isFinite(now.getTime()))throw Error('Invalid collector input');
  if(bucket&&!isPlayBucket(bucket))throw Error('Invalid Play reporting bucket');
  const parts=Object.fromEntries(dayFormatter.formatToParts(now).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
  const today=parts.year+'-'+parts.month+'-'+parts.day;
  const months=[offsetDay(today.slice(0,7)+'-01',-1).slice(0,7),today.slice(0,7)];
  const tasks=[
    ...months.flatMap(month=>BULK.map(spec=>()=>bulk(request,bucket,spec,month,
      spec.review?dateString(now):today))),
    ...SETS.map(spec=>()=>collectVitals(request,spec,today)),
  ];
  const datasets=await bounded(tasks);
  datasets.push(output({id:'installRetentionCohorts',source:'PLAY_GCS_BULK',
    reason:'LEGACY_RETAINED_INSTALLERS_EXPORT_RETIRED; NO CURRENT RETENTION COHORT EXPORT CONFIGURED'},'UNSUPPORTED'));
  return {packageName:PACKAGE,generatedAt:now.toISOString(),datasets};
}
