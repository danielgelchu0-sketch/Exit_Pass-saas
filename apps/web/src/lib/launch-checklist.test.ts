import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SUPPORT_TELEGRAM_HANDLE, getTelegramSupportUrl } from './support.ts';

function readWebFile(relativePath: string): string {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), 'utf8');
}

function stripCommentsAndTypeScriptChecks(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/===\s*'UNVERIFIED_OFFLINE'/g, '')
    .replace(/===\s*'ENTITLEMENT_REQUIRED'/g, '')
    .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];/g, '');
}

test('P8-02 360x800 mobile viewport, timed 0ms CSS, and math/table containment invariants hold', () => {
  const indexHtml = readWebFile('index.html');
  assert.ok(indexHtml.includes('width=device-width, initial-scale=1.0'));
  assert.ok(indexHtml.includes('<title>Exit_Pass</title>'));

  const tokensCss = readWebFile('src/styles/tokens.css');
  assert.ok(tokensCss.includes('--ep-topbar-height: 3.5rem'));
  assert.ok(tokensCss.includes('--ep-touch-min: 3rem'));
  assert.ok(tokensCss.includes("[data-exam-mode='timed']"));
  assert.ok(tokensCss.includes('transition-duration: 0ms !important'));
  assert.ok(tokensCss.includes('animation-duration: 0ms !important'));

  const indexCss = readWebFile('src/styles/index.css');
  assert.ok(indexCss.includes('.ep-math-block'));
  assert.ok(indexCss.includes('.ep-table-scroll'));
  assert.ok(indexCss.includes('overflow-x: auto'));
  assert.ok(indexCss.includes('max-width: 100%'));
});

test('P8-02 /help FAQ and @Exit_pass Telegram DM links are present across login, shell, and checkout status but excluded during TIMED exams', () => {
  assert.equal(DEFAULT_SUPPORT_TELEGRAM_HANDLE, 'Exit_pass');
  assert.equal(getTelegramSupportUrl(), 'https://t.me/Exit_pass');

  const loginPage = readWebFile('src/pages/LoginPage.tsx');
  assert.ok(loginPage.includes('props.onOpenHelp'));
  assert.ok(loginPage.includes('getTelegramSupportUrl()'));
  assert.ok(loginPage.includes('How to Use &amp; FAQ'));
  assert.ok(loginPage.includes('Help on Telegram (@{telegramHandle})'));
  assert.ok(loginPage.includes('Sign in to Exit_Pass'));
  assert.ok(loginPage.includes('<AnimatedLogo'));
  assert.ok(loginPage.includes('Forgot password?'));
  assert.ok(loginPage.includes('Switched device?'));
  assert.ok(loginPage.includes('One device per account'));
  assert.ok(loginPage.includes('Terms of use'));
  assert.ok(loginPage.includes('Email or password is incorrect.'));
  assert.ok(loginPage.includes('autoComplete="one-time-code"'));
  assert.ok(loginPage.includes('Change email'));
  assert.ok(loginPage.includes('one timed mock and one full Practice mock for free.'));

  const helpPage = readWebFile('src/pages/HelpPage.tsx');
  assert.ok(helpPage.includes('4 Steps to Get Started'));
  assert.ok(
    helpPage.includes(
      'Enter your email address (phone is optional). We email you a 6-digit verification code.',
    ),
  );
  assert.ok(helpPage.includes('reset your password'));
  assert.ok(helpPage.includes('bank card'));
  assert.ok(helpPage.includes('Exam Mode'));
  assert.ok(helpPage.includes('Practice Mode'));
  assert.ok(helpPage.includes('50%'));
  assert.ok(helpPage.includes('Passed'));
  assert.ok(helpPage.includes('Failed'));
  assert.ok(helpPage.includes('payment reference number'));
  assert.ok(helpPage.includes('Message @{telegramHandle} on Telegram'));
  assert.ok(helpPage.includes('getTelegramSupportUrl()'));

  const checkoutStatusPage = readWebFile('src/pages/CheckoutStatusPage.tsx');
  assert.ok(checkoutStatusPage.includes('payment reference number'));
  assert.ok(checkoutStatusPage.includes('Copy payment number'));
  assert.ok(checkoutStatusPage.includes('Contact Support on Telegram (@{telegramHandle})'));
  assert.ok(checkoutStatusPage.includes('getTelegramSupportUrl()'));

  const appShell = readWebFile('src/components/AppShell.tsx');
  assert.ok(appShell.includes("data-exam-mode={timedExamActive ? 'timed' : undefined}"));
  assert.ok(appShell.includes('{!timedExamActive && ('));
  assert.ok(appShell.includes("props.onNavigate('help')"));
  assert.ok(appShell.includes("props.onNavigate('terms')"));
  assert.ok(appShell.includes("props.onNavigate('privacy')"));
  assert.ok(appShell.includes('Get All Exams'));
  assert.ok(appShell.includes('Telegram Support (@{telegramHandle})'));

  const appTsx = readWebFile('src/App.tsx');
  assert.ok(
    appTsx.includes(
      "const isTimedExamActive = activeRoute === 'exam' && activeAttempt?.mode === 'TIMED'",
    ),
  );
  assert.ok(appTsx.includes("hideChrome={activeRoute === 'exam'}"));
  assert.ok(appTsx.includes('isTimedExamActive={isTimedExamActive}'));

  const examPlayer = readWebFile('src/pages/ExamPlayerPage.tsx');
  assert.equal(examPlayer.includes('t.me'), false);
  assert.equal(examPlayer.includes('Exit_pass'), false);
  assert.equal(examPlayer.includes("'/help'"), false);
  assert.ok(examPlayer.includes('h-[3.5rem]'));
  assert.ok(examPlayer.includes('min-h-[48px]'));
});

test('P8-02 learner-facing pages never expose internal jargon (Dorm Mode, Blueprint Module, tx_ref, etc.)', () => {
  const learnerFiles = [
    'src/App.tsx',
    'src/components/AppShell.tsx',
    'src/components/SeasonPassUpgradeCard.tsx',
    'src/components/SeasonPassShowcaseModal.tsx',
    'src/pages/LoginPage.tsx',
    'src/pages/OnboardingPage.tsx',
    'src/pages/HelpPage.tsx',
    'src/pages/CheckoutPage.tsx',
    'src/pages/CheckoutStatusPage.tsx',
    'src/pages/ExamPlayerPage.tsx',
    'src/pages/ExamReviewPage.tsx',
    'src/pages/ReadinessPage.tsx',
    'src/pages/DeleteAccountPage.tsx',
    'src/pages/AboutPage.tsx',
  ];

  const forbiddenTerms = [
    'Dorm Mode',
    'Blueprint Module',
    'tx_ref',
    'UNVERIFIED_OFFLINE',
    'ENTITLEMENT_REQUIRED',
  ];

  for (const file of learnerFiles) {
    const cleaned = stripCommentsAndTypeScriptChecks(readWebFile(file));
    for (const term of forbiddenTerms) {
      assert.equal(
        cleaned.includes(term),
        false,
        `Forbidden internal term "${term}" found in learner file ${file}`,
      );
    }
  }

  const examReview = readWebFile('src/pages/ExamReviewPage.tsx');
  assert.ok(examReview.includes('Taken offline'));
  assert.ok(examReview.includes("result.passed ? 'Passed' : 'Failed'"));
  assert.ok(examReview.includes('Wrong Only'));
});

test('P9-01/P9-02/P9-05 Play Store TWA Companion Mode, assetlinks, and /delete-account invariants hold', () => {
  const viteConfig = readWebFile('vite.config.ts');
  assert.ok(viteConfig.includes('/^\\/\\.well-known\\//'));

  const assetlinksRaw = readWebFile('public/.well-known/assetlinks.json');
  const assetlinks = JSON.parse(assetlinksRaw) as Array<{
    relation: string[];
    target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
  }>;
  assert.equal(assetlinks[0]?.target.namespace, 'android_app');
  assert.equal(assetlinks[0]?.target.package_name, 'et.exitpass.app');

  const upgradeCard = readWebFile('src/components/SeasonPassUpgradeCard.tsx');
  assert.ok(upgradeCard.includes('companionMode'));
  assert.ok(upgradeCard.includes('Check Account Status'));

  const appTsx = readWebFile('src/App.tsx');
  assert.ok(appTsx.includes("pathname === '/delete-account'"));
  assert.ok(appTsx.includes('resolvePlayTwaMode'));
  assert.ok(appTsx.includes('isOpen={!isPlayTwa && !hasActivePass && showcaseOpen}'));
  assert.ok(
    appTsx.includes('showUnlockPassCta={!isPlayTwa && (session === null || !hasActivePass)}'),
  );
});

test('P10-05 account signup is email-first with no SMS OTP and optional contact phone', () => {
  const loginPage = readWebFile('src/pages/LoginPage.tsx');
  const onboardingPage = readWebFile('src/pages/OnboardingPage.tsx');
  assert.ok(loginPage.includes('Email Address'));
  assert.ok(!loginPage.includes('Contact Phone'));
  assert.ok(onboardingPage.includes('Contact Phone (optional)'));
  assert.ok(loginPage.includes('No SMS code is sent.'));
  assert.ok(loginPage.includes('<AnimatedLogo'));
  assert.ok(loginPage.includes('Check your email inbox and Spam folder'));
  assert.ok(
    loginPage.includes('We will verify this email and use it for password resets and Chapa receipts.'),
  );
  assert.ok(loginPage.includes("{mode !== 'signin' && ("));
  assert.ok(loginPage.includes("const purpose = mode === 'recover' ? 'recover' : 'signup';"));

  const animatedLogo = readWebFile('src/components/AnimatedLogo.tsx');
  assert.ok(animatedLogo.includes('ep-logo-badge'));
  assert.ok(animatedLogo.includes('ep-logo-book'));
  assert.ok(animatedLogo.includes('ep-wordmark-text'));
  assert.ok(animatedLogo.includes('#0F5C4D'));
  assert.ok(animatedLogo.includes('#FFFFFF'));

  const indexCss = readWebFile('src/styles/index.css');
  assert.ok(indexCss.includes('font-size: 1rem;'));
  assert.ok(indexCss.includes('.ep-tab-active'));
  assert.ok(indexCss.includes('.ep-link'));
});

test('About Exit_Pass, Powered by Biruhdigital, Version 1.0, and framed mobile layout invariants hold', () => {
  const appShell = readWebFile('src/components/AppShell.tsx');
  assert.ok(appShell.includes('About Exit_Pass'));
  assert.ok(appShell.includes("handleMenuNavigate('about')"));
  assert.ok(appShell.includes("props.onNavigate('about')"));
  assert.ok(appShell.includes('Biruhdigital'));
  assert.ok(appShell.includes('Version'));
  assert.ok(appShell.includes('px-4 py-5 sm:py-8'));

  const indexCss = readWebFile('src/styles/index.css');
  assert.ok(indexCss.includes('rounded-xl border border-border bg-surface p-5 sm:p-6'));

  const aboutPage = readWebFile('src/pages/AboutPage.tsx');
  assert.ok(aboutPage.includes('About Exit_Pass'));
  assert.ok(aboutPage.includes('Powered by Biruhdigital'));
  assert.ok(aboutPage.includes('Version 1.0'));
  assert.ok(aboutPage.includes('INDEPENDENT_EXAM_PREP_NOTICE'));

  const appTsx = readWebFile('src/App.tsx');
  assert.ok(appTsx.includes("pathname === '/about'"));
  assert.ok(appTsx.includes('<AboutPage'));
});
