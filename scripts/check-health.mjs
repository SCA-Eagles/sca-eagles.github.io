// Read-only health check: failure appears in Actions; notifications depend on
// repository/user notification settings. No Cloudflare credentials required.
const deadline=90*60*1000;
const get=async(url,headers={})=>{
  const r=await fetch(url,{headers,signal:AbortSignal.timeout(20000),cache:'no-store'});
  if(!r.ok)throw Error('Health endpoint returned HTTP '+r.status);
  return r.json();
};
const errors=[];
try{
  const status=await get('https://sca-eagles.github.io/status.json?v='+Date.now());
  const age=Date.now()-Date.parse(status.fetchedAt);
  if(!Number.isFinite(age)||age<0||age>deadline)errors.push('Published schedule is over 90 minutes old or its timestamp is invalid');
  if(!Array.isArray(status.schedules)||status.schedules.length!==2||status.schedules.some(s=>!s.ok))errors.push('Published sources did not both report success');
  console.log('Published successful refresh:',status.fetchedAt);
}catch(e){errors.push('Could not verify public schedule: '+e.message);}
try{
  const repo=process.env.SCA_REPOSITORY,token=process.env.GH_TOKEN;
  if(!repo||!token)throw Error('GitHub health-check environment missing');
  const runs=await get('https://api.github.com/repos/'+repo+'/actions/workflows/refresh.yml/runs?branch=main&status=completed&per_page=1',{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'});
  const run=runs.workflow_runs?.[0];
  if(!run||run.conclusion!=='success')errors.push('Latest completed schedule refresh did not succeed');
  console.log('Latest completed refresh:',run?.html_url||'none',run?.conclusion||'unknown');
}catch(e){errors.push('Could not verify Actions refresh: '+e.message);}
if(errors.length){for(const e of errors)console.error('::error::'+e);process.exitCode=1;}
