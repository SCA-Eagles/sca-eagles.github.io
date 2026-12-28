import {test,expect} from '@playwright/test';

const DAY='2026-12-29';

async function collectContrastFailures(page){
  return page.evaluate(()=>{
    const parse=value=>{
      const m=String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?/);
      return m?{r:+m[1],g:+m[2],b:+m[3],a:m[4]==null?1:+m[4]}:null;
    };
    const lum=({r,g,b})=>{
      const f=c=>{c/=255;return c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4;};
      return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b);
    };
    const contrast=(fg,bg)=>(Math.max(lum(fg),lum(bg))+0.05)/(Math.min(lum(fg),lum(bg))+0.05);
    const effectiveBg=el=>{
      let node=el;
      const stack=[];
      while(node&&node.nodeType===1){
        const c=parse(getComputedStyle(node).backgroundColor);
        if(c&&c.a>0) stack.push(c);
        node=node.parentElement;
      }
      let out={r:255,g:255,b:255,a:1};
      for(let i=stack.length-1;i>=0;i--){
        const c=stack[i];
        out={
          r:Math.round(c.r*c.a+out.r*(1-c.a)),
          g:Math.round(c.g*c.a+out.g*(1-c.a)),
          b:Math.round(c.b*c.a+out.b*(1-c.a)),
          a:1
        };
      }
      return out;
    };
    const failures=[];
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT);
    while(walker.nextNode()){
      const el=walker.currentNode;
      if(el.closest('[hidden], .print-sheet, script, style, noscript')) continue;
      const style=getComputedStyle(el);
      if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0) continue;
      if(el.disabled) continue;
      const text=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).filter(Boolean).join(' ');
      if(!text) continue;
      const rect=el.getBoundingClientRect();
      if(rect.width<2||rect.height<2) continue;
      const fg=parse(style.color);
      if(!fg||fg.a===0) continue;
      const bg=effectiveBg(el);
      const ratio=contrast(fg,bg);
      if(ratio<4.5){
        failures.push({
          ratio:Math.round(ratio*100)/100,
          color:style.color,
          background:`rgb(${bg.r}, ${bg.g}, ${bg.b})`,
          text:text.slice(0,80),
          selector:`${el.tagName.toLowerCase()}${el.id?'#'+el.id:''}${el.className?'.'+String(el.className).trim().replace(/\s+/g,'.'):''}`
        });
      }
    }
    return failures;
  });
}

async function settle(page){
  await page.waitForTimeout(250);
}

async function expectReadable(page,label){
  await settle(page);
  const failures=await collectContrastFailures(page);
  expect(failures,`${label} contrast failures:\n${failures.map(f=>`${f.ratio} ${f.color} on ${f.background} ${f.selector} "${f.text}"`).join('\n')}`).toEqual([]);
}

async function openView(page,view){
  if(await page.locator('.bottom-nav').isVisible()) await page.locator(`.bottom-nav [data-view="${view}"]`).click();
  else await page.locator(`#${view==='overview'?'overview':view}Tab`).click();
}

async function ready(page,url){
  await page.goto(url);
  await expect(page.locator('#freshness')).toContainText('Updated');
}

async function setExplicitDark(page){
  const theme=await page.locator('html').getAttribute('data-theme');
  if(theme==='auto') await page.locator('#themeToggle').click();
  else if(theme==='light'){
    await page.locator('#themeToggle').click();
    await page.locator('#themeToggle').click();
  }
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('html')).toHaveAttribute('data-resolved-theme','dark');
  await settle(page);
}

async function openTools(page){
  await page.locator('#toolsToggle').click();
  await expect(page.locator('#toolsDrawer')).toBeVisible();
}

async function closeTools(page){
  if(await page.locator('#toolsDrawer').isVisible()) await page.locator('#toolsClose').click();
  await expect(page.locator('#toolsDrawer')).toBeHidden();
}

async function exerciseDarkViews(page,label){
  await expect(page.locator('#overviewView')).toBeVisible();
  await expect(page.locator('#overviewView .event .when').filter({hasText:/TBD|9am|6–8pm/}).first()).toBeVisible();
  await expect(page.locator('#overviewView .event.note .name').filter({hasText:/Field notes|Gym notes/}).first()).toBeVisible();
  const timeColor=await page.locator('#overviewView .event .when').first().evaluate(el=>getComputedStyle(el).color);
  const noteColor=await page.locator('#overviewView .event.note .name').first().evaluate(el=>getComputedStyle(el).color);
  expect(timeColor).not.toBe('rgb(16, 31, 50)');
  expect(timeColor).not.toBe('rgb(16, 46, 81)');
  expect(noteColor).not.toBe('rgb(21, 42, 67)');
  expect(noteColor).not.toBe('rgb(16, 46, 81)');
  await expectReadable(page,`${label} Today`);

  if(await page.locator('#filterToggle').isVisible()){
    await page.locator('#filterToggle').click();
    await expect(page.locator('#teamFilters')).toBeVisible();
    await expectReadable(page,`${label} Filters`);
  }

  await openView(page,'month');
  await expect(page.locator('#monthView')).toBeVisible();
  await expect(page.locator('#monthView .month-date').first()).toBeVisible();
  await expectReadable(page,`${label} Month`);

  await openView(page,'timeline');
  await expect(page.locator('#timelineView')).toBeVisible();
  await expectReadable(page,`${label} Timeline`);

  await openView(page,'games');
  await expect(page.locator('#gamesView')).toBeVisible();
  await expectReadable(page,`${label} Games`);

  const game=page.locator('#gamesView .game-clickable').first();
  await expect(game).toBeVisible();
  await game.click();
  await expect(page.locator('#gameDaySheet')).toBeVisible();
  await expectReadable(page,`${label} Game Details`);
  await page.locator('.close-game').click();
  await expect(page.locator('#gameDaySheet')).toBeHidden();

  await openTools(page);
  await expect(page.locator('#favoritePicker')).toBeVisible();
  await page.locator('#recentChanges summary').click();
  await expectReadable(page,`${label} Tools`);
  await closeTools(page);
}

test('dark mode text meets WCAG AA contrast across dashboard views',async({page})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  await page.setViewportSize(page.viewportSize()?.width===390?{width:390,height:844}:{width:1280,height:800});
  await ready(page,`/?view=overview&date=${DAY}`);
  await setExplicitDark(page);
  await exerciseDarkViews(page,'explicit dark');
  expect(errors.filter(text=>!/game-locations|Failed to load resource|net::ERR/i.test(text))).toEqual([]);
});

test('auto theme with prefers-color-scheme dark meets WCAG AA contrast',async({page})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  await page.emulateMedia({colorScheme:'dark'});
  await page.setViewportSize(page.viewportSize()?.width===390?{width:390,height:844}:{width:1280,height:800});
  await ready(page,`/?view=overview&date=${DAY}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme','auto');
  await expect(page.locator('html')).toHaveAttribute('data-resolved-theme','dark');
  await exerciseDarkViews(page,'auto + OS dark');
  expect(errors.filter(text=>!/game-locations|Failed to load resource|net::ERR/i.test(text))).toEqual([]);
});
