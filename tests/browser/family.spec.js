import {test,expect} from '@playwright/test';
const date='2026-12-04';
async function openTools(page){
  if(!(await page.locator('#favoritesPanel').isVisible())) await page.locator('#toolsToggle').click();
  await expect(page.locator('#toolsDrawer')).toBeVisible();
  await expect(page.locator('#favoritesPanel')).toBeVisible();
}
async function closeTools(page){
  if(await page.locator('#toolsDrawer').isVisible()) await page.locator('#toolsClose').click();
  await expect(page.locator('#toolsDrawer')).toBeHidden();
}
test('favorites, filters, links, games and offline reload work on desktop and mobile',async({page,context})=>{
  await page.addInitScript(()=>{Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.lastShared=data.url;}});});
  await page.goto('/?view=games&date='+date);
  await expect(page.locator('#freshness')).toContainText('Updated');
  await expect(page.locator('#gamesView')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Upcoming games'})).toBeVisible();
  await openTools(page);
  await expect(page.locator('#toolsDrawer .tools-section h3')).toHaveText(['My Teams','Calendar Subscribe','Recent Changes','Share / Print']);
  await expect(page.locator('#toolsFavorites')).toHaveCount(0);
  await expect(page.locator('#editFavorites')).toHaveCount(0);
  const options=await page.locator('#favoritePicker option').evaluateAll(xs=>xs.slice(1).map(x=>x.value));
  expect(options.length).toBeGreaterThan(1);
  await page.locator('#favoritePicker').selectOption(options[0]);await page.locator('#addFavorite').click();
  await page.locator('#favoritePicker').selectOption(options[1]);await page.locator('#addFavorite').click();
  await expect(page.locator('#favoriteList .favorite-chip')).toHaveCount(2);
  await expect(page.locator('#myTeamsToggle')).toHaveAttribute('aria-pressed','true');
  await closeTools(page);
  await page.reload();
  await expect(page.locator('#freshness')).toContainText('Updated');
  await expect(page.locator('#myTeamsToggle')).toHaveAttribute('aria-pressed','true');
  await openTools(page);
  await page.locator('#shareSchedule').click();
  await closeTools(page);
  const shared=await page.evaluate(()=>window.lastShared);
  expect(new URL(shared).searchParams.getAll('teams')).toEqual(options.slice(0,2));
  const other=await context.newPage();await other.goto(shared);
  await expect(other.locator('#freshness')).toContainText('Updated');
  await expect(other.locator('#myTeamsToggle')).toHaveAttribute('aria-pressed','true');
  await other.close();
  await page.locator('#myTeamsToggle').click();
  await expect(page.locator('#myTeamsToggle')).toHaveAttribute('aria-pressed','false');
  await openTools(page);
  await page.locator('#recentChanges summary').click();
  await expect(page.locator('#changeList')).toContainText('No recorded changes for this selection in the last 72 hours');
  await closeTools(page);
  await expect(page.locator('#gamesView')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);await page.reload();
  await expect(page.locator('#freshness')).toContainText('Offline / saved schedule');
  await expect(page.locator('#gamesView')).toBeVisible();
  await context.setOffline(false);
});
test('recent changes hide entries older than 72 hours and events before today',async({page})=>{
  await page.goto('/');
  await expect(page.locator('#freshness')).toContainText('Updated');
  const teamKeys=await page.locator('#teamFilter option').evaluateAll(xs=>xs.map(x=>x.value).filter(v=>v&&v!=='all'));
  expect(teamKeys.length).toBeGreaterThan(1);
  const [teamA,teamB]=teamKeys;
  const {fetchedAt}=await (await page.request.get('/status.json')).json();
  const now=Date.now();
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Phoenix',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const [year,month,day]=today.split('-').map(Number);
  const yesterday=new Date(Date.UTC(year,month-1,day-1)).toISOString().slice(0,10);
  const entry=(kind,teamKey,hoursAgo,date,title)=>({
    kind,teamKey,detectedAt:new Date(now-hoursAgo*3600000).toISOString(),
    before:kind==='added'?null:{date,start:600,end:660,title,description:'',location:'Field'},
    after:kind==='removed'?null:{date,start:720,end:780,title,description:'',location:'Field'}
  });
  await page.route('**/schedule-changes.json**',route=>route.fulfill({
    contentType:'application/json',
    body:JSON.stringify({fetchedAt,teams:[],entries:[
      entry('updated',teamA,1,today,'Alpha practice window'),
      entry('added',teamA,73,today,'Old alpha change'),
      entry('added',teamB,2,yesterday,'Yesterday soccer game'),
      entry('added',teamB,3,today,'Beta soccer practice'),
      entry('removed',teamA,0.5,today,'Removed today item')
    ]})
  }));
  await page.reload();
  await expect(page.locator('#freshness')).toContainText('Updated');
  await openTools(page);
  await page.locator('#recentChanges summary').click();
  const list=page.locator('#changeList');
  await expect(list).toContainText('Alpha practice window');
  await expect(list).toContainText('Beta soccer practice');
  await expect(list).toContainText('Removed today item');
  await expect(list).not.toContainText('Old alpha change');
  await expect(list).not.toContainText('Yesterday soccer game');
  await expect(page.locator('#changesSummary')).toHaveText('Recent schedule changes (3)');
  await closeTools(page);
  if(!(await page.locator('#teamFilter').isVisible()))await page.locator('#filterToggle').click();
  await page.locator('#teamFilter').selectOption(teamA);
  await expect(list).toContainText('Alpha practice window');
  await expect(list).toContainText('Removed today item');
  await expect(list).not.toContainText('Beta soccer practice');
  await expect(page.locator('#changesSummary')).toHaveText('Recent schedule changes (2)');
  await openTools(page);
  await page.locator('#favoritePicker').selectOption(teamB);
  await page.locator('#addFavorite').click();
  await expect(page.locator('#myTeamsToggle')).toHaveAttribute('aria-pressed','true');
  await expect(list).toContainText('Beta soccer practice');
  await expect(list).not.toContainText('Alpha practice window');
  await expect(list).not.toContainText('Removed today item');
  await expect(page.locator('#changesSummary')).toHaveText('Recent schedule changes (1)');
});
test('recent changes hide description-only updates and keep time or location changes',async({page})=>{
  await page.goto('/');
  await expect(page.locator('#freshness')).toContainText('Updated');
  const teamKeys=await page.locator('#teamFilter option').evaluateAll(xs=>xs.map(x=>x.value).filter(v=>v&&v!=='all'));
  expect(teamKeys.length).toBeGreaterThan(1);
  const [teamA,teamB]=teamKeys;
  const {fetchedAt}=await (await page.request.get('/status.json')).json();
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Phoenix',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const value=(teamKey,title,extra)=>({date:today,start:600,end:660,title,description:'Dismissal: 2:15pm',location:'Field',teamKey,...extra});
  await page.route('**/schedule-changes.json**',route=>route.fulfill({
    contentType:'application/json',
    body:JSON.stringify({fetchedAt,teams:[],entries:[
      {kind:'updated',teamKey:teamA,detectedAt:fetchedAt,before:value(teamA,'Dismissal only basketball'),after:value(teamA,'Dismissal only basketball',{description:'Dismissal: 1:45pm · Transportation: Bus 4'})},
      {kind:'updated',teamKey:teamA,detectedAt:fetchedAt,before:value(teamA,'Title only label'),after:value(teamA,'Renamed title only')},
      {kind:'updated',teamKey:teamA,detectedAt:fetchedAt,before:value(teamA,'Timed practice window'),after:value(teamA,'Timed practice window',{start:720,end:780,description:'Transportation: Bus 9'})},
      {kind:'updated',teamKey:teamB,detectedAt:fetchedAt,before:value(teamB,'Moved to the gym'),after:value(teamB,'Moved to the gym',{location:'Away gym'})},
      {kind:'added',teamKey:teamB,detectedAt:fetchedAt,before:null,after:value(teamB,'Added soccer contest')},
      {kind:'removed',teamKey:teamA,detectedAt:fetchedAt,before:value(teamA,'Removed soccer contest'),after:null}
    ]})
  }));
  await page.reload();
  await expect(page.locator('#freshness')).toContainText('Updated');
  await openTools(page);
  await page.locator('#recentChanges summary').click();
  await expect(page.locator('#recentChanges .timeline-intro').first()).toContainText('date, time, or location');
  const list=page.locator('#changeList');
  await expect(list).toContainText('Timed practice window');
  await expect(list).toContainText('Moved to the gym');
  await expect(list).toContainText('Away gym');
  await expect(list).toContainText('Added soccer contest');
  await expect(list).toContainText('Removed soccer contest');
  await expect(list).not.toContainText('Dismissal only basketball');
  await expect(list).not.toContainText('Title only label');
  await expect(list).not.toContainText('Renamed title only');
  await expect(list).not.toContainText('Bus 4');
  await expect(list).not.toContainText('Bus 9');
  await expect(list).not.toContainText('Previous details');
  await expect(list).not.toContainText('Updated details');
  await expect(page.locator('#changesSummary')).toHaveText('Recent schedule changes (4)');
});
