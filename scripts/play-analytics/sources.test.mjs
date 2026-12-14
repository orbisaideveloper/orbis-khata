import test from 'node:test';
import assert from 'node:assert/strict';
import {collectSources} from './sources.mjs';
const now=new Date('2026-12-09T02:30:00Z');
const bucket='pubsite_prod_rev_0123456789';
const no=()=>({status:'NOT_FOUND'});
const ok=data=>({status:'OK',data});
const csv=(s,utf16=false)=>utf16?Buffer.concat([Buffer.from([255,254]),Buffer.from(s,'utf16le')]):Buffer.from(s,'utf8');
const date=(year,month,day)=>({year,month,day,timeZone:{id:'America/Los_Angeles'}});
const daily=(end=date(2026,12,7))=>({freshnessInfo:{freshnesses:[{aggregationPeriod:'DAILY',latestEndTime:end}]}});
const rows=(day,dim,metric='crashRate',value='0')=>({
  aggregationPeriod:'DAILY',startTime:date(2026,12,day),
  dimensions:dim?[dim]:[],metrics:[{metric,decimalValue:{value}}],
});
function pick(report,id,month) {return report.datasets.find(s=>s.id===id&&s.month===month);}
async function collect(request,b=bucket) {return collectSources({request,bucket:b,now});}
function resource(url) {const u=new URL(url);return u.host==='storage.googleapis.com'?decodeURIComponent(u.pathname.split('/o/')[1]):u.pathname;}
test('only pinned application and known reporting objects; unset or invalid bucket fails closed',async()=>{
  const visited=[];
  const report=await collectSources({request:url=>{visited.push(new URL(url));return no();},now});
  assert.ok(visited.length>0&&visited.every(u=>u.host==='playdeveloperreporting.googleapis.com'&&u.pathname.includes('/apps/com.orbisaideveloper.khata/')));
  assert.equal(pick(report,'installsByCountry','2026-12').status,'NOT_CONFIGURED');
  assert.equal(pick(report,'installRetentionCohorts').status,'UNSUPPORTED');
  await assert.rejects(()=>collect(no,'../../invalid'),/Invalid Play reporting bucket/u);
});
test('install UTF-16, documented country and version paths, measured zero distinct from blank',async()=>{
  const seen=[];
  const report=await collect((url,o)=>{
    const p=resource(url);seen.push(p);
    assert.match(p,/com\.orbisaideveloper\.khata/u);
    if(p.startsWith('stats/')) assert.equal(o.format,'bytes');
    if(p.endsWith('_202612_country.csv')&&p.startsWith('stats/installs'))return ok(csv('Date,Package Name,Country,Daily Device Installs,Daily User Uninstalls,Installs on active devices\r\n2026-12-05,com.orbisaideveloper.khata,IN,0,,0\r\n',true));
    if(p.endsWith('_202612_app_version.csv')&&p.startsWith('stats/installs'))return ok(csv('Date,Package Name,App Version Code,Daily Device Installs\n2026-12-05,com.orbisaideveloper.khata,20,12\n'));
    return no();
  });
  assert.equal(pick(report,'installsByCountry','2026-12').status,'ZERO');
  assert.deepEqual(pick(report,'installsByCountry','2026-12').rows,[{date:'2026-12-05',countryCode:'IN',metrics:{dailyDeviceInstalls:0,installsOnActiveDevices:0}}]);
  assert.deepEqual(pick(report,'installsByVersion','2026-12').rows,[{date:'2026-12-05',versionCode:20,metrics:{dailyDeviceInstalls:12}}]);
  assert.ok(seen.includes('stats/installs/installs_com.orbisaideveloper.khata_202611_country.csv'));
  assert.equal(pick(report,'installsByCountry','2026-11').providerLagPossible,false);
});
test('review text, link, and source identifiers never escape in successful aggregate',async()=>{
  const report=await collect(url=>resource(url).endsWith('reviews_com.orbisaideveloper.khata_202612.csv')?
    ok(csv('Package Name,Review Submit Date and Time,Star Rating,Review Text,Review Link\r\ncom.orbisaideveloper.khata,2026-12-01T10:05:00Z,5,"PRIVATE-Y, with ""quote"" and\r\n multiline",https://private.test/review-key\r\ncom.orbisaideveloper.khata,2026-12-01T12:05:00Z,1,"",\r\n')):no());
  const review=pick(report,'reviewStarCounts','2026-12');
  assert.equal(review.status,'OK');
  assert.deepEqual(review.rows,[{date:'2026-12-01',metrics:{stars1:1,stars2:0,stars3:0,stars4:0,stars5:1}}]);
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE-Y|review-key|https:\/\/private\.test/u);
});
test('malformed rows, wrong package, duplicate keys, out of range numbers and unknown review input do not escape',async()=>{
  for(const row of ['2026-12-01,com.some.other.app,IN,1',
    '2026-12-01,com.orbisaideveloper.khata,IN,9007199254740992','2026-12-01,com.orbisaideveloper.khata,IN,"unclosed',
    '2026-12-30,com.orbisaideveloper.khata,IN,1','2026-12-01,com.orbisaideveloper.khata,IN,1\n2026-12-01,com.orbisaideveloper.khata,IN,1']){
    const report=await collect(url=>resource(url).endsWith('installs_com.orbisaideveloper.khata_202612_country.csv')?
      ok(csv('Date,Package Name,Country,Daily Device Installs\n'+row)):no());
    assert.equal(pick(report,'installsByCountry','2026-12').status,'INVALID_RESPONSE');
    assert.deepEqual(pick(report,'installsByCountry','2026-12').rows,[]);
  }
});
test('modern store acquisition, ratings, posting lag and permission statuses are distinct',async()=>{
  const report=await collect(url=>{
    const p=resource(url);
    if (p.endsWith('store_performance_com.orbisaideveloper.khata_202612_country.csv'))return ok(csv('Date,Package name,Country,Store listing acquisitions,Store listing visitors,Store listing conversion rate\n2026-12-05,com.orbisaideveloper.khata,IN,1,10,0.1\n'));
    if (p.endsWith('ratings_com.orbisaideveloper.khata_202612_country.csv'))return ok(csv('Date,Package Name,Country,Daily Average Rating,Total Average Rating\n2026-12-05,com.orbisaideveloper.khata,IN,,4.2\n'));
    if (p.endsWith('installs_com.orbisaideveloper.khata_202612_country.csv'))return ok(csv('Date,Package Name,Country,Daily Device Installs\n'));
    if (p.endsWith('installs_com.orbisaideveloper.khata_202611_country.csv'))return ok(csv('Date,Package Name,Country,Daily Device Installs\n'));
    if (p.endsWith('reviews_com.orbisaideveloper.khata_202612.csv'))return {status:'DENIED',data:{sensitive:'PRIVATE-Y'}};
    return no();
  });
  assert.deepEqual(pick(report,'storeAcquisitionByCountry','2026-12').rows[0].metrics,{storeListingAcquisitions:1,storeListingVisitors:10,storeListingConversionRate:0.1});
  assert.deepEqual(pick(report,'ratingsByCountry','2026-12').rows[0].metrics,{totalAverageRating:4.2});
  assert.equal(pick(report,'installsByCountry','2026-12').status,'DELAYED');
  assert.equal(pick(report,'installsByCountry','2026-11').status,'NO_DATA');
  assert.equal(pick(report,'reviewStarCounts','2026-12').status,'DENIED');
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE-Y/u);
});
test('Store Performance accepts the spaced country header without accepting an unknown dimension',async()=>{
  for (const header of ['Country / region','Country/region','Country','Region']) {
    const report=await collect(url=>resource(url).endsWith('store_performance_com.orbisaideveloper.khata_202611_country.csv')?
      ok(csv(`Date,Package name,${header},Store listing acquisitions,Store listing visitors,Store listing conversion rate\r\n2026-11-04,com.orbisaideveloper.khata,Other,0,2,0.0\r\n2026-11-05,com.orbisaideveloper.khata,Other,3,8,0.375\r\n`,true)):no());
    const result=pick(report,'storeAcquisitionByCountry','2026-11');
    if (header==='Region') {
      assert.equal(result.status,'INVALID_RESPONSE');
      assert.deepEqual(result.rows,[]);
    } else {
      assert.equal(result.status,'OK',header);
      assert.deepEqual(result.rows,[
        {date:'2026-11-04',countryCode:'Other',metrics:{storeListingAcquisitions:0,storeListingVisitors:2,storeListingConversionRate:0}},
        {date:'2026-11-05',countryCode:'Other',metrics:{storeListingAcquisitions:3,storeListingVisitors:8,storeListingConversionRate:0.375}},
      ]);
    }
  }
});
test('Vitals uses freshness exclusive calendar bound, compatible targeted dimensions and native rollup values',async()=>{
  const requests=[];
  const report=await collect((url,o)=>{
    const p=resource(url);
    if(p.endsWith('/crashRateMetricSet'))return ok(daily());
    if(!p.endsWith('/crashRateMetricSet:query'))return no();
    assert.equal(o.retry,true);assert.equal(o.method,'POST');
    requests.push(o.body);
    const dim=o.body.dimensions[0];
    const value=dim==='versionCode'?{dimension:dim,int64Value:'20'}:dim?{dimension:dim,stringValue:'IN'}:undefined;
    return ok({rows:[rows(3,value,'crashRate28dUserWeighted','0.003')]});
  });
  assert.equal(requests.length,3);
  assert.deepEqual(requests[0].timelineSpec,{aggregationPeriod:'DAILY',startTime:date(2026,11,9),endTime:date(2026,12,7)});
  assert.equal(pick(report,'crashRateMetricSet').providerLagPossible,true);
  assert.deepEqual(pick(report,'crashRateMetricSetByVersionCode').rows,[{date:'2026-12-03',versionCode:20,metrics:{crashRate28dUserWeighted:0.003}}]);
  assert.deepEqual(pick(report,'crashRateMetricSetByCountryCode').rows,[{date:'2026-12-03',countryCode:'IN',metrics:{crashRate28dUserWeighted:0.003}}]);
});
test('Vitals paginates boundedly and distinguishes incomplete page, malformed provider rows and empty freshness',async()=>{
  const report=await collect((url,{body})=>{
    const p=resource(url);
    if(p.endsWith('/crashRateMetricSet'))return ok(daily());
    if(p.endsWith('/crashRateMetricSet:query')&&body.dimensions.length===0){
      if(body.pageToken)return {status:'TEMPORARY',data:{sensitive:'PRIVATE-Y'}};
      return ok({rows:[rows(6)],nextPageToken:'unprinted-page-token'});
    }
    if(p.endsWith('/crashRateMetricSet:query'))return ok({rows:[rows(7)]}); // excludes Dec 7
    if(p.endsWith('/anrRateMetricSet'))return ok({});
    if(p.endsWith('/slowStartRateMetricSet'))return ok(daily(date(2026,2,31)));
    return no();
  });
  assert.equal(pick(report,'crashRateMetricSet').status,'PARTIAL');
  assert.equal(pick(report,'crashRateMetricSet').cause,'TEMPORARY');
  assert.equal(pick(report,'crashRateMetricSet').rows.length,1);
  assert.equal(pick(report,'crashRateMetricSetByVersionCode').status,'INVALID_RESPONSE');
  assert.equal(pick(report,'anrRateMetricSet').status,'DELAYED');
  assert.equal(pick(report,'slowStartRateMetricSet').status,'INVALID_RESPONSE');
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE-Y|unprinted-page-token/u);
});
test('Vitals repeated/past-bound paging cannot loop or claim complete coverage',async()=>{
  for(const repeat of [false,true]){
    let requests=0;
    const report=await collect((url,{body})=>{
      const p=resource(url);
      if(p.endsWith('/errorCountMetricSet'))return ok(daily());
      if(p.endsWith('/errorCountMetricSet:query')){
        requests++;
        assert.deepEqual(body.dimensions,['reportType']);
        assert.deepEqual(body.metrics,['errorReportCount','distinctUsers']);
        const dimension={dimension:'reportType',stringValue:'CRASH'};
        return ok({rows:[rows(requests,dimension,'errorReportCount','4')],nextPageToken:repeat?'repeat':String(requests)});
      }
      return no();
    });
    assert.equal(requests,repeat?2:4);
    const result=pick(report,'errorCountMetricSet');
    assert.equal(result.status,repeat?'INVALID_RESPONSE':'LIMIT_REACHED');
    if(!repeat)assert.equal(result.rows[0].reportType,'CRASH');
  }
});

test('actual-format bucket builds pinned Play GCS media routes; invalid buckets do not reach a provider', async () => {
  let gcs = 0;
  await collect((input, opts) => {
    const u = new URL(input);
    if (u.hostname === 'storage.googleapis.com') {
      gcs++;
      assert.match(u.pathname, /^\/storage\/v1\/b\/pubsite_prod_0123456789\/o\//u);
      assert.equal(u.search, '?alt=media');
      assert.equal(opts.format, 'bytes');
      assert.match(resource(input), /com\.orbisaideveloper\.khata/u);
    }
    return no();
  }, 'pubsite_prod_0123456789');
  assert.equal(gcs, 14);
  for (const input of ['pubsite_prod_rev_', 'pubsite_prod_0123456789%2fother', 'pubsite_prod_' + '1'.repeat(33)]) {
    await assert.rejects(collect(() => assert.fail('unexpected network request'), input), /Invalid Play reporting bucket/u);
  }
});
