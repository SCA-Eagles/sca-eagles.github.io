import {test,expect} from '@playwright/test';

async function ready(page){
  await page.goto('/');
  await expect(page.locator('#freshness')).toContainText('Updated');
  await expect(page.locator('#facilityStrip .facility-chip')).toHaveCount(3);
}

async function openGames(page){
  if(await page.locator('.bottom-nav').isVisible()) await page.locator('.bottom-nav [data-view="games"]').click();
  else await page.locator('#gamesTab').click();
  await expect(page.locator('#gamesView')).toBeVisible();
}

test('v2 chrome, search, pills, facilities and event details work',async({page})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  await page.setViewportSize(page.viewportSize()?.width===390?{width:390,height:844}:{width:1280,height:800});
  await ready(page);
  await expect(page.locator('#heroCard')).toHaveCount(0);
  await expect(page.getByText('Game Day Sheet')).toHaveCount(0);
  await expect(page.locator('#scheduleSearch')).toBeVisible();
  await expect(page.locator('#quickPills .quick-pill')).toHaveCount(6);
  const pillBoxes=await page.locator('#quickPills .quick-pill').evaluateAll(nodes=>nodes.map(node=>{
    const box=node.getBoundingClientRect();
    return {top:box.top,label:node.textContent};
  }));
  expect(pillBoxes.map(item=>item.label)).toEqual(['All','Games Only','Home','Away','HS','MS']);
  if((page.viewportSize()?.width||1280)<=768){
    expect(Math.max(...pillBoxes.map(item=>item.top))-Math.min(...pillBoxes.map(item=>item.top))).toBeLessThan(2);
    const pillStyle=await page.locator('#quickPills').evaluate(node=>{
      const style=getComputedStyle(node);
      return {wrap:style.flexWrap,overflowX:style.overflowX};
    });
    expect(pillStyle.wrap).toBe('nowrap');
    expect(['auto','scroll']).toContain(pillStyle.overflowX);
    const lastPill=await page.locator('#quickPills .quick-pill').nth(5).boundingBox();
    expect(lastPill).toBeTruthy();
    expect(lastPill.x+lastPill.width).toBeLessThanOrEqual((page.viewportSize()?.width||390)+1);
  }
  await expect(page.locator('#facilityStrip .facility-chip')).toHaveCount(3);
  await expect(page.locator('#facilityStrip .facility-chip').nth(0)).toBeVisible();
  await expect(page.locator('#facilityStrip .facility-chip').nth(1)).toBeVisible();
  await expect(page.locator('#facilityStrip .facility-chip').nth(2)).toBeVisible();
  await expect(page.locator('#facilityStrip .facility-chip').nth(0)).toContainText('Field');
  await expect(page.locator('#facilityStrip .facility-chip').nth(1)).toContainText('Baseball');
  await expect(page.locator('#facilityStrip .facility-chip').nth(2)).toContainText('Gym');
  await expect(page.locator('#facilityStrip')).not.toContainText('No remaining campus activity listed');
  await expect(page.locator('#facilityStrip .facility-chip').nth(0)).toHaveAttribute('aria-label', /Main Field:/);
  await expect(page.locator('#facilityStrip .facility-chip').nth(1)).toHaveAttribute('aria-label', /Baseball Field:/);
  await expect(page.locator('#facilityStrip .facility-chip').nth(2)).toHaveAttribute('aria-label', /Gym:/);
  await expect(page.locator('#facilityStrip .facility-dot')).toHaveCount(3);
  const stripBox=await page.locator('#facilityStrip').boundingBox();
  const firstBox=await page.locator('#facilityStrip .facility-chip').nth(0).boundingBox();
  const lastBox=await page.locator('#facilityStrip .facility-chip').nth(2).boundingBox();
  expect(stripBox && firstBox && lastBox).toBeTruthy();
  expect(Math.abs(firstBox.y-lastBox.y)).toBeLessThan(2);
  expect(lastBox.x+lastBox.width).toBeLessThanOrEqual(stripBox.x+stripBox.width+1);
  await page.locator('#facilityStrip .facility-chip').nth(0).click();
  await expect(page.locator('#facilityStrip .facility-chip').nth(0)).toHaveAttribute('aria-pressed','true');
  await page.locator('#facilityStrip .facility-chip').nth(0).click();
  await expect(page.locator('#facilityStrip .facility-chip').nth(0)).toHaveAttribute('aria-pressed','false');
  await page.locator('#scheduleSearch').fill('basketball');
  await expect(page.locator('#clearSearch')).toBeVisible();
  await page.locator('[data-pill="games"]').click();
  await expect(page.locator('[data-pill="games"]')).toHaveAttribute('aria-pressed','true');
  await page.locator('#clearSearch').click();
  await page.locator('[data-pill="all"]').click();
  await openGames(page);
  const eventCard=page.locator('#gamesView .game-clickable').first();
  await expect(eventCard).toBeVisible();
  await eventCard.click();
  await expect(page.locator('#gameDaySheet')).toBeVisible();
  await expect(page.locator('#gameDayContent')).toContainText(/Apple Maps|Google Maps|Location not listed|Facility|Time/);
  await expect(page.locator('#gameDayContent')).not.toContainText('No unique official listing matched this game.');
  await expect(page.locator('#gameDayContent').getByRole('button',{name:/Share/})).toHaveCount(2);
  if (await page.locator('#gameDayContent').getByText('Home', {exact:true}).count()) {
    await expect(page.locator('#gameDayContent')).toContainText('14400 N Tatum Blvd, Phoenix, AZ 85032');
    await expect(page.locator('#gameDayContent')).not.toContainText('Address not listed');
  }
  await page.locator('.close-game').click();
  await expect(page.locator('#gameDaySheet')).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(errors.filter(text=>!/game-locations|Failed to load resource|net::ERR/i.test(text))).toEqual([]);
});

test('mobile bottom nav, tools drawer, dark mode and print sheet',async({page})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await expect(page.locator('#heroCard')).toHaveCount(0);
  await expect(page.locator('.bottom-nav')).toBeVisible();
  await expect(page.locator('.toolbar .tabs')).toBeHidden();
  await expect(page.locator('#printWeekTop')).toHaveCount(0);
  await expect(page.locator('#myTeamsToggle')).toBeVisible();
  await expect(page.locator('.v2-tools-row')).not.toContainText('Print Week');
  await expect(page.locator('#overviewDetails .overview-date')).toBeVisible();
  await expect(page.locator('#overviewDetails')).not.toContainText('Today at a Glance');
  await expect(page.locator('#overviewDetails')).not.toContainText('Today’s schedule');
  await expect(page.locator('#overviewDetails')).not.toContainText('View timeline');
  await expect(page.locator('#overviewDetails')).not.toContainText('Full schedule');
  const overviewTop=await page.locator('#overviewView').evaluate(node=>node.getBoundingClientRect().top);
  expect(overviewTop).toBeLessThan(560);
  await expect(page.locator('#overviewView .facility-lane').first()).toBeVisible();
  await page.locator('.bottom-nav [data-view="month"]').click();
  await expect(page.locator('#monthView')).toBeVisible();
  await page.locator('.bottom-nav [data-view="overview"]').click();
  await expect(page.locator('#overviewView')).toBeVisible();
  await page.locator('#toolsToggle').click();
  await expect(page.locator('#toolsDrawer')).toBeVisible();
  await expect(page.locator('#toolsDrawer .tools-section h3')).toHaveText(['My Teams','Calendar Subscribe','Recent Changes','Share / Print']);
  await expect(page.locator('#toolsFavorites')).toHaveCount(0);
  await expect(page.locator('#editFavorites')).toHaveCount(0);
  await expect(page.locator('#shareSchedule')).toBeVisible();
  await expect(page.locator('#printWeek')).toBeVisible();
  await expect(page.locator('#favoritesPanel')).toBeVisible();
  await page.locator('#toolsClose').click();
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.emulateMedia({media:'print'});
  await expect(page.locator('#facilityStrip')).toBeHidden();
  await expect(page.locator('#printSheet')).toBeVisible();
  await expect(page.locator('#printSheet')).toContainText('SCA Weekly Athletics Schedule');
  await expectPrintLightMode(page);
  await page.emulateMedia({media:'screen'});
  expect(errors).toEqual([]);
});

async function expectPrintLightMode(page){
  const colors=await page.evaluate(()=>{
    const read=el=>{
      const style=getComputedStyle(el);
      return {background:style.backgroundColor,color:style.color};
    };
    return {
      html:read(document.documentElement),
      body:read(document.body),
      app:read(document.querySelector('.app')),
      sheet:read(document.querySelector('#printSheet')),
      heading:read(document.querySelector('#printSheet h1')),
      cell:read(document.querySelector('#printSheet td')||document.querySelector('#printSheet th'))
    };
  });
  const white='rgb(255, 255, 255)';
  const darkText=new Set(['rgb(11, 31, 58)','rgb(17, 17, 17)']);
  for(const part of [colors.html,colors.body,colors.app,colors.sheet]){
    expect(part.background).toBe(white);
  }
  for(const part of [colors.html,colors.body,colors.app,colors.sheet,colors.heading,colors.cell]){
    expect(darkText.has(part.color)).toBe(true);
  }
}

test('print media stays light even when Dark Mode or OS dark preference is active',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.emulateMedia({media:'print',colorScheme:'dark'});
  await expect(page.locator('#printSheet')).toBeVisible();
  await expectPrintLightMode(page);
  await page.emulateMedia({media:'screen',colorScheme:'dark'});
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','auto');
  await page.emulateMedia({media:'print',colorScheme:'dark'});
  await expect(page.locator('html')).toHaveAttribute('data-resolved-theme','dark');
  await expectPrintLightMode(page);
  await page.emulateMedia({media:'screen',colorScheme:'light'});
});

test('facility pills stay on one line and show open, upcoming, and busy states',async({page})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  const mockedNow='2027-01-05T00:15:00.000Z';
  await page.clock.install({time:new Date(mockedNow)});
  await page.route(/\/(facilities|transportation|status|schedule-changes)\.json/,async route=>{
    const response=await route.fetch();
    const data=await response.json();
    data.fetchedAt=mockedNow;
    if(data.lastCheckedAt) data.lastCheckedAt=mockedNow;
    if(Array.isArray(data.schedules)) data.schedules.forEach(item=>{item.fetchedAt=mockedNow;});
    await route.fulfill({response,json:data});
  });
  await page.setViewportSize({width:360,height:800});
  await ready(page);
  const chips=page.locator('#facilityStrip .facility-chip');
  await expect(chips).toHaveCount(3);
  await expect(chips.nth(0).locator('.facility-status')).toHaveText(/^(Open|Busy|\d{1,2}:\d{2}[ap]|TBD)$/);
  await expect(chips.nth(1).locator('.facility-status')).toHaveText(/^(Open|Busy|\d{1,2}:\d{2}[ap]|TBD)$/);
  await expect(chips.nth(2).locator('.facility-status')).toHaveText(/^(Open|Busy|\d{1,2}:\d{2}[ap]|TBD)$/);
  const states=await chips.evaluateAll(nodes=>nodes.map(node=>({
    lane:node.dataset.lane,
    state:node.dataset.state,
    status:node.querySelector('.facility-status')?.textContent||'',
    label:node.getAttribute('aria-label')||'',
    title:node.getAttribute('title')||''
  })));
  expect(states.map(item=>item.lane)).toEqual(['field','baseball','gym']);
  expect(states.some(item=>item.state==='busy'&&item.status==='Busy'&&/Busy now/.test(item.label))).toBe(true);
  expect(states.some(item=>item.state==='next'&&/^\d{1,2}:\d{2}[ap]$/.test(item.status)&&/Next at /.test(item.label))).toBe(true);
  expect(states.some(item=>item.state==='open'&&item.status==='Open'&&/no remaining campus activity listed/.test(item.label))).toBe(true);
  for(const item of states) expect(item.title).toBe(item.label);
  const boxes=await chips.evaluateAll(nodes=>nodes.map(node=>{
    const box=node.getBoundingClientRect();
    return {top:box.top,right:box.right,left:box.left};
  }));
  expect(Math.max(...boxes.map(box=>box.top))-Math.min(...boxes.map(box=>box.top))).toBeLessThan(2);
  expect(Math.max(...boxes.map(box=>box.right))).toBeLessThanOrEqual(360);
  const lastFilter=await page.locator('#quickPills .quick-pill').nth(5).boundingBox();
  expect(lastFilter).toBeTruthy();
  expect(lastFilter.x+lastFilter.width).toBeLessThanOrEqual(360);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await expect(page.locator('#facilityStrip')).not.toContainText('No remaining campus activity listed');
  expect(errors.filter(text=>!/game-locations|Failed to load resource|net::ERR/i.test(text))).toEqual([]);
});

test('desktop keeps horizontal tabs and family overlap banner can appear',async({page})=>{
  await page.setViewportSize({width:1280,height:800});
  await ready(page);
  await expect(page.locator('#heroCard')).toHaveCount(0);
  await expect(page.locator('.toolbar .tabs')).toBeVisible();
  await expect(page.locator('.bottom-nav')).toBeHidden();
  await expect(page.locator('#printWeekTop')).toHaveCount(0);
  await expect(page.locator('#myTeamsToggle')).toBeVisible();
  await page.locator('#toolsToggle').click();
  await expect(page.locator('#favoritesPanel')).toBeVisible();
  const options=await page.locator('#favoritePicker option').evaluateAll(xs=>xs.slice(1,3).map(x=>x.value));
  expect(options.length).toBe(2);
  await page.locator('#favoritePicker').selectOption(options[0]);
  await page.locator('#addFavorite').click();
  await page.locator('#favoritePicker').selectOption(options[1]);
  await page.locator('#addFavorite').click();
  await expect(page.locator('#favoriteList .favorite-chip')).toHaveCount(2);
  await page.locator('#toolsClose').click();
  await expect(page.locator('#overlapBanner')).toHaveCount(1);
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-resolved-theme','dark');
});

test('away game rows offer a one-tap Maps link without opening game details',async({page})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  const mockedNow='2027-01-11T18:00:00.000Z';
  const facilities={
    ok:true,
    fetchedAt:mockedNow,
    sheets:[{name:'Winter',rows:[
      ['','Field Schedule','','','Baseball Field Schedule','','Gym Schedule',''],
      ['Date','MS Football','MS Soccer','HS Girls Flag Football','MS Baseball','','HS Girls Varsity Basketball',''],
      ['','','','','','Field Notes','','Gym Notes']
    ]}]
  };
  const transportation={
    ok:true,
    fetchedAt:mockedNow,
    sheets:[{name:'2026-2027 Transportation',rows:[
      ['Date','Team','Dismissal','Time','Opponent','Home/Away','Venue','Transportation'],
      ['Monday, January 11, 2027','HS-Varsity Boys Basketball','X','5:30pm','Away Opponent','A','Heritage High School','Van K'],
      ['Monday, January 11, 2027','HS-Varsity Girls Basketball','X','TBD','Tournament Opponent','A','',''],
      ['Monday, January 11, 2027','HS-JV Boys Basketball','X','4:00pm','Home Opponent','H','SCA','x']
    ]}]
  };
  const status={
    fetchedAt:mockedNow,
    lastCheckedAt:mockedNow,
    schedules:[{ok:true,fetchedAt:mockedNow},{ok:true,fetchedAt:mockedNow}]
  };
  await page.clock.install({time:new Date(mockedNow)});
  await page.route(/\/(facilities|transportation|status|schedule-changes|game-locations)\.json/,async route=>{
    const url=route.request().url();
    if(url.includes('facilities.json')) return route.fulfill({contentType:'application/json',body:JSON.stringify(facilities)});
    if(url.includes('transportation.json')) return route.fulfill({contentType:'application/json',body:JSON.stringify(transportation)});
    if(url.includes('status.json')) return route.fulfill({contentType:'application/json',body:JSON.stringify(status)});
    if(url.includes('game-locations.json')) return route.fulfill({contentType:'application/json',body:JSON.stringify({checkedAt:mockedNow,records:[]})});
    return route.fulfill({contentType:'application/json',body:JSON.stringify({fetchedAt:mockedNow,entries:[],teams:[]})});
  });
  await page.goto('/?view=games&date=2027-01-11');
  await expect(page.locator('#freshness')).toContainText('Updated');
  await expect(page.locator('#gamesView')).toBeVisible();
  const awayCard=page.locator('#gamesView .event.game').filter({hasText:'Away Opponent'}).first();
  await expect(awayCard).toBeVisible();
  const maps=awayCard.locator('.away-maps-link');
  await expect(maps).toBeVisible();
  await expect(maps).toHaveAttribute('target','_blank');
  await expect(maps).toHaveAttribute('rel','noopener noreferrer');
  await expect(maps).toHaveAttribute('href',/google\.com\/maps\/search/);
  const metaAlign=await awayCard.locator('.meta').evaluate(node=>getComputedStyle(node).alignItems);
  expect(metaAlign).toBe('center');
  const chipHeights=await awayCard.locator('.meta .tag').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().height));
  expect(chipHeights.length).toBeGreaterThan(0);
  expect(Math.max(...chipHeights)).toBeLessThan(32);
  const popupPromise=page.waitForEvent('popup');
  await maps.click();
  const popup=await popupPromise;
  expect(popup.url()).toMatch(/google\.com\/maps\/search/);
  await popup.close();
  await expect(page.locator('#gameDaySheet')).toBeHidden();
  const homeCard=page.locator('#gamesView .event.game').filter({hasText:'Home Opponent'}).first();
  await expect(homeCard).toBeVisible();
  await expect(homeCard.locator('.away-maps-link')).toHaveCount(0);
  const noDestinationCard=page.locator('#gamesView .event.game').filter({hasText:'Tournament Opponent'}).first();
  await expect(noDestinationCard).toBeVisible();
  await expect(noDestinationCard.locator('.away-maps-link')).toHaveCount(0);
  expect(errors.filter(text=>!/game-locations|Failed to load resource|net::ERR/i.test(text))).toEqual([]);
});

test('calendar subscribe box stays readable in dark mode',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await ready(page);
  await page.locator('#toolsToggle').click();
  await page.locator('#toolsCalendar').click();
  await expect(page.locator('#calendarSubscribe')).toBeVisible();
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  const colors=await page.locator('#calendarSubscribe').evaluate(node=>{
    const style=getComputedStyle(node);
    const label=getComputedStyle(node.querySelector('.subscribe-label'));
    const hint=getComputedStyle(node.querySelector('.subscribe-hint'));
    return {background:style.backgroundColor,color:style.color,label:label.color,hint:hint.color};
  });
  expect(colors.background).not.toBe('rgb(255, 255, 255)');
  expect(colors.color).not.toBe('rgb(16, 46, 81)');
  expect(colors.label).not.toBe('rgb(16, 45, 81)');
  const contrast=await page.evaluate(()=>{
    const parse=value=>{
      const m=String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m?[Number(m[1]),Number(m[2]),Number(m[3])]:[0,0,0];
    };
    const lum=([r,g,b])=>{
      const f=c=>{c/=255;return c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4;};
      return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b);
    };
    const box=document.querySelector('#calendarSubscribe');
    const bg=lum(parse(getComputedStyle(box).backgroundColor));
    const fg=lum(parse(getComputedStyle(box.querySelector('.subscribe-label')).color));
    const lighter=Math.max(bg,fg),darker=Math.min(bg,fg);
    return (lighter+0.05)/(darker+0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await page.emulateMedia({colorScheme:'dark'});
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','auto');
  await expect(page.locator('html')).toHaveAttribute('data-resolved-theme','dark');
  const autoDark=await page.locator('#calendarSubscribe').evaluate(node=>getComputedStyle(node).backgroundColor);
  expect(autoDark).not.toBe('rgb(255, 255, 255)');
});
