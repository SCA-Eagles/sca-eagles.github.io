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
  await expect(page.locator('#facilityStrip .facility-chip')).toHaveCount(3);
  await expect(page.locator('#facilityStrip .facility-chip').nth(0)).toBeVisible();
  await expect(page.locator('#facilityStrip .facility-chip').nth(1)).toBeVisible();
  await expect(page.locator('#facilityStrip .facility-chip').nth(2)).toBeVisible();
  await expect(page.locator('#facilityStrip')).toContainText('Main Field');
  await expect(page.locator('#facilityStrip')).toContainText('Baseball Field');
  await expect(page.locator('#facilityStrip')).toContainText('Gym');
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
  await page.locator('.bottom-nav [data-view="month"]').click();
  await expect(page.locator('#monthView')).toBeVisible();
  await page.locator('.bottom-nav [data-view="overview"]').click();
  await expect(page.locator('#overviewView')).toBeVisible();
  await page.locator('#toolsToggle').click();
  await expect(page.locator('#toolsDrawer')).toBeVisible();
  await expect(page.locator('#shareSchedule')).toBeVisible();
  await expect(page.locator('#printWeek')).toBeVisible();
  await page.locator('#toolsClose').click();
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.emulateMedia({media:'print'});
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

test('desktop keeps horizontal tabs and family overlap banner can appear',async({page})=>{
  await page.setViewportSize({width:1280,height:800});
  await ready(page);
  await expect(page.locator('#heroCard')).toHaveCount(0);
  await expect(page.locator('.toolbar .tabs')).toBeVisible();
  await expect(page.locator('.bottom-nav')).toBeHidden();
  await page.locator('#toolsToggle').click();
  await page.locator('#editFavorites').click();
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
