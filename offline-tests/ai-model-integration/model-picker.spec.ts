import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const origin = 'http://127.0.0.1:18779';
const storageKey = 'pwappy_ai_config_v1';
const argon = 'gemini-4-argon';
const carbon = 'gemini-4-carbon';
const flash = 'gemini-3.8-flash';
const expectedChoices = [flash, 'gemini-3.5-flash-lite', carbon, 'gemini-4-neon', 'gemini-4-hydrogen'];

for (const savedModel of [null, argon]) {
    test(savedModel ? 'Both pickers migrate stored Argon to Carbon' : 'Both pickers offer Carbon and default to Flash', async ({context, page}) => {
        const dist = process.env.PWAPPY_LOCAL_WEB_DIST;
        if (!dist) throw new Error('Set PWAPPY_LOCAL_WEB_DIST to the fixture build output directory');

        // Real editor components with synthetic read responses; never allow outbound requests.
        await context.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort('blockedbyclient');
            if (url.pathname === '/') return route.fulfill({path: path.join(dist, 'index.html'), contentType: 'text/html'});
            if (url.pathname === '/components.js') return route.fulfill({path: path.join(dist, 'components.js'), contentType: 'text/javascript'});
            if (url.pathname === '/empty.css') return route.fulfill({path: path.join(dist, 'empty.css'), contentType: 'text/css'});
            if (route.request().method() === 'GET' && url.pathname === '/read/v1/ai-script-coding') {
                return route.fulfill({json: {code: 200, details: {aiCodeRequests: []}}});
            }
            if (route.request().method() === 'GET' && url.pathname === '/read/v1/pwappy-points') {
                return route.fulfill({json: {code: 200, details: {pwappyPoints: 1000}}});
            }
            return route.abort('blockedbyclient');
        });
        if (savedModel) {
            await page.addInitScript(({key, model}) => {
                if (localStorage.getItem(key)) return;
                localStorage.setItem(key, JSON.stringify({
                    coder: {model, useOnsenUI: false},
                    agent: {architectModel: model, documentationModel: model, maxHistory: 8},
                }));
            }, {key: storageKey, model: savedModel});
        }

        page.setDefaultTimeout(10000);
        await page.goto(origin + '/?identKey=fixtureident&appKey=fixtureapp&version=1');
        const expected = savedModel ? carbon : flash;
        for (const reload of [false, true]) {
            if (reload) await page.reload();
            await page.getByRole('button', {name: 'Coding', exact: true}).click();
            await page.locator('ai-coder-window #setting-btn').click();
            const coding = page.locator('ai-coder-window #setting-window select.modern-select');
            await expect(coding).toHaveValue(expected);
            await expect(coding.locator('option[value="' + carbon + '"]')).toHaveText('Gemini 4 Carbon');
            expect(await coding.locator('option').evaluateAll(items => items.map(i => (i as HTMLOptionElement).value))).toEqual(expectedChoices);

            await page.getByRole('button', {name: 'Agent', exact: true}).click();
            await page.locator('agent-chat-window .settings-btn').click();
            const agent = page.locator('agent-chat-window #agent-model-select');
            await expect(agent).toHaveValue(expected);
            await expect(agent.locator('option[value="' + carbon + '"]')).toHaveText('Gemini 4 Carbon');
            expect(await agent.locator('option').evaluateAll(items => items.map(i => (i as HTMLOptionElement).value))).toEqual(expectedChoices);
        }
        if (savedModel) {
            const config = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), storageKey);
            expect(config.coder).toMatchObject({model: carbon, useOnsenUI: false});
            expect(config.agent).toMatchObject({architectModel: carbon, documentationModel: carbon, maxHistory: 8});
        }
    });
}
