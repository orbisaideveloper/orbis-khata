import {test, expect, type Page} from '@playwright/test'

async function expectSeparateDues(page: Page, outstandingBills:string) {
    const shell=page.locator('.module-shell');
    await expect(shell.locator('.dl-r3-home-summary').first().locator('dd')).toHaveText(['₹০.০০','₹০.০০']);
    await shell.getByRole('button',{name:'মেনু খুলুন',exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'মাসিক বিল',exact:true}).click();
    const summary=shell.locator('.daily-bills-summary');
    await summary.locator('summary').click();
    await expect(summary.locator('p')).toContainText(outstandingBills);
    await shell.getByRole('button',{name:'ফিরুন',exact:true}).click();
}

async function openReview(page: Page, reject=false) {
    await page.clock.setFixedTime(new Date('2026-12-15T06:00:00Z'));
    await page.goto('/preview/daily-ledger/household-removal-review.html'+(reject?'?reject=1':''));
    const shell=page.locator('.module-shell');
    await expect(shell.locator('.ms-cash')).toHaveText('₹৫৫০.০০');
    await expectSeparateDues(page,'₹১,০০০.০০');
    await shell.locator('.ms-bottom').getByRole('button',{name:'বাজেট',exact:true}).click();
    await expect(shell.locator('.daily-budget-totals dd')).toHaveText(['₹১,৪০০.০০','₹৪৫০.০০','₹৯৫০.০০']);
    await shell.getByRole('button',{name:'সংসার',exact:true}).click();
    return shell;
}
async function holdBill(page: Page) {
    const card=page.getByRole('button',{name:/^মাসিক বিল/});
    await card.scrollIntoViewIfNeeded();
    const box=await card.boundingBox();
    if(!box) throw new Error('Missing household card');
    const session=await page.context().newCDPSession(page);
    try {
        await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+25,y:box.y+22}]});
        await expect(page.locator('.r3-household-card-actions')).toBeVisible();
        await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } finally { await session.detach(); }
    return page.locator('.r3-household-card-actions');
}

test('synthetic household bulk removal restores cash and dues together after two confirmations', async ({page}, info) => {
    const shell=await openReview(page);
    const snap=(name:string)=>page.screenshot({path:info.outputPath(name+'.png'),animations:'disabled',scale:'css'});
    const actions=await holdBill(page);
    await snap('01-Category-Actions');
    await actions.getByRole('button',{name:'মুছুন',exact:true}).click();
    await expect(actions.getByRole('alert')).toContainText('লেনদেন, বিল, পেমেন্ট ও বরাদ্দ');
    await expect(shell.getByRole('button',{name:/^মাসিক বিল/})).toHaveCount(1); // The second confirmation has not been given yet.
    await snap('02-Removal-Confirmation');
    await actions.getByRole('button',{name:'হিসাবসহ মুছে ফেলুন'}).click();
    await expect(actions).toHaveCount(0);
    await expect(shell.getByRole('button',{name:/^মাসিক বিল/})).toHaveCount(0);
    await expect(shell.getByText('ক্যাটাগরি ও সংশ্লিষ্ট হিসাব মুছে গেছে')).toBeVisible();
    await expect(shell.getByRole('button',{name:/^কিস্তি/})).toBeVisible();
    await expect(shell.getByRole('button',{name:/^পড়াশোনা/})).toBeVisible();
    await snap('03-Category-Removed');
    await shell.locator('.ms-bottom').getByRole('button',{name:'হোম',exact:true}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹৮৫০.০০');
    await expect(shell.locator('.dl-r3-metric[data-tone="out"]')).toContainText('₹১৫০.০০');
    await expectSeparateDues(page,'₹৫০০.০০');
    await snap('04-Reconciled-Home');
    await shell.locator('.ms-bottom').getByRole('button',{name:'বাজেট',exact:true}).click();
    if (!(await shell.getByRole('heading',{name:'সংসার',exact:true}).count())) await shell.getByRole('button',{name:'সংসার',exact:true}).click();
    await expect(shell.getByRole('button',{name:/^মাসিক বিল/})).toHaveCount(0);
});
test('synthetic failed whole-category removal leaves original rows and balance unchanged', async ({page}) => {
    const shell=await openReview(page,true);
    const actions=await holdBill(page);
    await actions.getByRole('button',{name:'মুছুন',exact:true}).click();
    await actions.getByRole('button',{name:'হিসাবসহ মুছে ফেলুন'}).click();
    await expect(actions.getByText('পরিবর্তন সংরক্ষণ হয়নি')).toBeVisible();
    await actions.getByRole('button',{name:'বাতিল',exact:true}).click();
    await expect(shell.getByRole('button',{name:/^মাসিক বিল/})).toBeVisible();
    await shell.locator('.ms-bottom').getByRole('button',{name:'হোম',exact:true}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹৫৫০.০০');
    await expectSeparateDues(page,'₹১,০০০.০০');
});
