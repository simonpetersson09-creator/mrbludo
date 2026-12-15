/**
 * Stops the native build chain when a required AdMob patch or Capacitor method
 * registration is missing. The iOS pod compiles straight from node_modules, so
 * these files are exactly what Xcode builds.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { count, scopeText } from './admob-patch-lib.js';

const root = resolve('node_modules/@capacitor-community/admob');
const platform = process.argv[2] || 'ios';

const ios = 'ios/Sources/AdMobPlugin/';
const rewardedAndroid = 'android/src/main/java/com/getcapacitor/community/admob/rewarded/';
const checks = {
  ios: [
    ...['Banner/BannerExecutor.swift', 'Interstitial/AdInterstitialExecutor.swift'].map(file => [ios + file, [
      ['MRB_AD_LOAD_DIAGNOSTICS', 'strukturerad annonsladdningsdiagnostik'],
      ['"adLoadDiagnostic"', 'annonsdiagnostikhändelse'],
      ['GADErrorUserInfoKeyResponseInfo', 'SDK-svarsinformation'],
      ['reportLoadFailure(error, kind:', 'SDK-felkoppling'],
    ]]),
    [ios + 'AdMobPlugin.swift', [
      ['CAPPluginMethod(name: "noteAppOpenDiagnostic", returnType: CAPPluginReturnPromise)', 'registrering av noteAppOpenDiagnostic'],
      ['@objc func noteAppOpenDiagnostic(_ call: CAPPluginCall)', 'implementation av noteAppOpenDiagnostic'],
      ['diagnosticAttemptId', 'App Open försöks-ID'],
      ['MRB_READ_CONSENT', 'samtyckesläsning (patch-admob-consent.js)'],
      ['MRB_IOS_CONSENT_LIFECYCLE', 'samtyckesägarskap och ATT-beredskap'],
      ['UIApplication.shared.applicationState != .active', 'ATT endast i aktiv app'],
      ['trackingAuthorizationStatus == .notDetermined', 'ATT endast vid obesvarad status'],
      ['consentExecutor.consentUIBusy', 'ATT väntar på UMP-ruta'],
      ['@objc func getStoredConsentChoices(_ call: CAPPluginCall)', 'implementation av getStoredConsentChoices'],
      ['CAPPluginMethod(name: "getStoredConsentChoices", returnType: CAPPluginReturnPromise)', 'registrering av getStoredConsentChoices'],
      ['@objc func getConsentEligibility(_ call: CAPPluginCall)', 'implementation av getConsentEligibility'],
      ['CAPPluginMethod(name: "getConsentEligibility", returnType: CAPPluginReturnPromise)', 'registrering av getConsentEligibility'],
      ['import UserMessagingPlatform', 'import av UserMessagingPlatform'],
      ['MRB_PRIVACY_CACHE', 'integritetscache (patch-admob-privacy-cache.js)'],
      ['@objc func discardPrivacyCaches(_ call: CAPPluginCall)', 'implementation av discardPrivacyCaches'],
      ['CAPPluginMethod(name: "discardPrivacyCaches", returnType: CAPPluginReturnPromise)', 'registrering av discardPrivacyCaches'],
      ['"privacyCacheVersion": 1', 'svar från discardPrivacyCaches'],
      ['self.consentExecutor.plugin = self\n            self.consentExecutor.showPrivacyOptionsForm(', 'samtyckesbindning för integritetsformuläret'],
    ]],
    [ios + 'Consent/ConsentExecutor.swift', [['defer { self.consentUIBusy = false }', 'UMP-rutans faktiska avslut'], ['DispatchQueue.main.async {', 'UMP-svar på huvudtråd']]],
    ...['Interstitial/AdInterstitialExecutor.swift', 'Rewarded/AdRewardExecutor.swift'].map(file => [ios + file, [
      ['func discardPrivacyCache()', 'cacherensning för helskärmsannons'],
      ['MRB_FULLSCREEN_LOAD_OWNER', 'SDK-laddningsägarskap'],
      ['self.pendingLoads[adUnitID] === owner', 'SDK-svarsägare'],
      ['pending.calls.append(call)', 'återbruk av SDK-laddning'],
    ]]),
    [ios + 'Banner/BannerExecutor.swift', [['func discardPrivacyCache()', 'cacherensning för banner']]],
    [ios + 'AppOpen/AppOpenAdPlugin.swift', [['func discardPrivacyCache()', 'cacherensning för appstartsannons'],
      ['call.reject(message, nil, nil, details)', 'strukturerad App Open felkod/feldomän']]],
    [ios + 'AppOpen/AppOpenAdManager.swift', [
      ['MRB_APP_OPEN_LOAD_GENERATION', 'App Open laddningsgeneration'],
      ['privacyInvalidated = true', 'ogiltigförklaring av gammal App Open-hanterare'],
      ['guard !self.privacyInvalidated else { invalidated(); return }', 'App Open SDK-/svarsgräns'],
      ['adDidRecordImpression', 'verklig App Open impression'],
      ['diagnostic("load_requested")', 'native App Open laddningsgräns'],
      ['MRB_APP_OPEN_EXPIRY', "appstartsannonsens 45-minutersutgång (patch-admob-app-open.js)"],
      ['private let maxAdAge: TimeInterval = 45 * 60', '45-minutersgräns för sparad appstartsannons'],
      ['discardExpiredAd', 'rensning av för gammal appstartsannons'],
      ['MRB_APP_OPEN_DIAGNOSTICS_V2', 'App Open livscykeldiagnostik V2'],
      ['"load_no_fill"', 'App Open no-fill klassificering'],
      ['noteCachedAd("presentation_requested")', 'App Open presentation separat från impression'],
    ]],
  ],
  android: [
    ...['banner/BannerExecutor.java', 'interstitial/AdInterstitialExecutor.java'].map(file => ['android/src/main/java/com/getcapacitor/community/admob/' + file, [
      ['MRB_AD_LOAD_DIAGNOSTICS', 'strukturerad annonsladdningsdiagnostik'],
      ['"adLoadDiagnostic"', 'annonsdiagnostikhändelse'],
      ['getAdapterResponses()', 'SDK-svarsinformation'],
      [file.startsWith('banner')
        ? '                            super.onAdFailedToLoad(adError);\n                            return;\n                        }\n\n                        reportLoadFailure(adError);'
        : 'reportLoadFailure(error);', 'SDK-felkoppling i felhanteraren'],
    ]]),
    ...['interstitial/AdInterstitialExecutor.java', 'rewarded/AdRewardExecutor.java'].map(file => ['android/src/main/java/com/getcapacitor/community/admob/' + file, [
      ['public void discardPrivacyCache()', 'cacherensning för helskärmsannons'],
      ['MRB_FULLSCREEN_LOAD_OWNER', 'SDK-laddningsägarskap'],
      ['pendingLoads.get(id) != owner', 'SDK-svarsägare'],
      ['pending.calls.add(call)', 'återbruk av SDK-laddning'],
      ['final int generation = privacyGeneration', 'generation före schemalagt SDK-anrop'],
    ]]),
    [rewardedAndroid + 'AdRewardExecutor.java', [
      ['LOVABLE_ATTEMPT_PATCH', 'Rewarded attemptId-patch'],
      ...['Showed', 'FailedToShow', 'Dismissed'].map(event => [
        `RewardAdPluginEvents.INSTANCE.get${event}()`, `Rewarded publik getter get${event}() (privata Kotlin-fält får inte användas)`,
      ]),
    ]],
    ['android/src/main/java/com/getcapacitor/community/admob/AdMob.java', [
      ['public void getStoredConsentChoices(final PluginCall call)', 'implementation av getStoredConsentChoices'],
      ['public void getConsentEligibility(final PluginCall call)', 'implementation av getConsentEligibility'],
      ['public void discardPrivacyCaches(final PluginCall call)', 'implementation av discardPrivacyCaches'],
    ]],
    ['android/src/main/java/com/getcapacitor/community/admob/appopen/AppOpenAdManager.kt', [
      ['MRB_APP_OPEN_EXPIRY', "appstartsannonsens 45-minutersutgång (patch-admob-app-open-android.js)"],
      ['maxAdAgeMs', '45-minutersgräns för sparad appstartsannons'],
      ['discardExpiredAd', 'rensning av för gammal appstartsannons'],
      ['age >= maxAdAgeMs', 'exakt utgångsvillkor'],
      ['45L * 60L * 1000L', 'exakt 45-minutersgräns'],
      ['discardExpiredAd()\n        if (appOpenAd != null)', 'utgång före återbruk'],
      ['discardExpiredAd()\n        if (appOpenAd == null || isShowingAd)', 'utgång före presentation'],
      ['discardExpiredAd()\n            return appOpenAd != null', 'utgång före statusläsning'],
    ]],
  ],
};

const droid = 'android/src/main/java/com/getcapacitor/community/admob/';
/**
 * Placement rules: [file, method signature (null = whole file), [[text, exact count, label]]].
 * A patch that lands in the wrong method, or is applied twice, fails here even
 * though the text itself is present somewhere in the file.
 */
const placements = {
  ios: [
    [ios + 'AdMobPlugin.swift', null, [
      ...['noteAppOpenDiagnostic', 'getStoredConsentChoices', 'getConsentEligibility', 'discardPrivacyCaches'].flatMap(name => [
        [`CAPPluginMethod(name: "${name}", returnType: CAPPluginReturnPromise)`, 1, `en registrering av ${name}`],
        [`@objc func ${name}(_ call: CAPPluginCall)`, 1, `en implementation av ${name}`],
      ]),
      ['            self.consentExecutor.plugin = self\n', 3, 'en samtyckesbindning per ingång'],
      ['CAPPluginMethod(name: "discardPrivacyCaches", returnType: CAPPluginReturnPromise),\n        CAPPluginMethod(name: "getStoredConsentChoices", returnType: CAPPluginReturnPromise),\n        CAPPluginMethod(name: "getConsentEligibility", returnType: CAPPluginReturnPromise),\n        CAPPluginMethod(name: "requestConsentInfo"', 1, 'stabil registreringsordning'],
    ]],
    [ios + 'AdMobPlugin.swift', '    @objc func loadAppOpen(', [
      ['diagnostic: { [weak self] stage, details in', 1, 'App Open-diagnostik i laddningen'],
      ['call.getString("diagnosticAttemptId")', 1, 'försöks-ID i laddningen'],
    ]],
    [ios + 'AdMobPlugin.swift', '    @objc func showAppOpen(', [['diagnostic', 0, 'ingen laddningsdiagnostik i visningen']]],
    [ios + 'AdMobPlugin.swift', '    @objc func requestConsentInfo(', [
      ['self.consentExecutor.plugin = self', 1, 'samtyckesbindning i requestConsentInfo'],
      ['self.recordAppOpenDiagnostic("consent_before")', 1, 'diagnostik före samtyckesfrågan'],
    ]],
    [ios + 'AdMobPlugin.swift', '    @objc func showConsentForm(', [['self.consentExecutor.plugin = self', 1, 'samtyckesbindning i showConsentForm']]],
    [ios + 'AdMobPlugin.swift', '    @objc func showPrivacyOptionsForm(', [['self.consentExecutor.plugin = self', 1, 'samtyckesbindning i showPrivacyOptionsForm']]],
    [ios + 'AdMobPlugin.swift', '    private func tryPendingTrackingAuthorization() {', [
      ['ATTrackingManager.trackingAuthorizationStatus == .notDetermined', 1, 'ATT endast vid obesvarad status'],
      ['UIApplication.shared.applicationState != .active', 1, 'ATT endast i aktiv app'],
      ['consentExecutor.consentUIBusy', 1, 'ATT väntar på UMP-ruta'],
      ['ATTrackingManager.requestTrackingAuthorization {', 1, 'en enda ATT-förfrågan'],
    ]],
    [ios + 'AdMobPlugin.swift', '    @objc func discardPrivacyCaches(', [['.discardPrivacyCache()', 4, 'cacherensning för alla fyra annonstyper']]],
    [ios + 'Consent/ConsentExecutor.swift', '    func requestConsentInfo(', [
      ['DispatchQueue.main.async {', 1, 'UMP-svar på huvudtråd'],
      ['self.plugin?.recordAppOpenDiagnostic(error == nil', 1, 'UMP-svarsdiagnostik'],
    ]],
    ...['showPrivacyOptionsForm', 'showConsentForm'].map(method => [ios + 'Consent/ConsentExecutor.swift', `    func ${method}(_ call: CAPPluginCall) {`, [
      ['guard !consentUIBusy else', 1, `UMP-spärr i ${method}`],
      ['consentUIBusy = true', 1, `UMP-rutans start i ${method}`],
      ['defer { self.consentUIBusy = false }', 1, `UMP-rutans avslut i ${method}`],
    ]]),
    [ios + 'AppOpen/AppOpenAdPlugin.swift', '    @objc func loadAppOpen(', [
      ['diagnostic: @escaping (String, [String: Any]) -> Void', 1, 'diagnostikparameter i laddningen'],
      ['let generation = Thread.isMainThread', 1, 'generation före schemalagd laddning'],
      ['guard generation == self.privacyGeneration', 3, 'generationskontroll i start, lyckat och misslyckat svar'],
      ['loadAd(diagnostic: diagnostic, onLoaded:', 1, 'diagnostik vidare till hanteraren'],
      ['call.reject(message, nil, nil, details)', 1, 'strukturerat laddningsfel'],
    ]],
    [ios + 'AppOpen/AppOpenAdPlugin.swift', '    @objc func showAppOpen(', [
      ['generation', 0, 'ingen generationskontroll i visningen'], ['diagnostic', 0, 'ingen laddningsdiagnostik i visningen'],
    ]],
    [ios + 'AppOpen/AppOpenAdManager.swift', '    public func loadAd(', [
      ['guard !self.privacyInvalidated else { invalidated(); return }', 3, 'generationsgräns före laddning, lyckat och misslyckat svar'],
      ['diagnostic("load_requested")', 1, 'en laddningsförfrågan'],
      ['"load_no_fill"', 1, 'no-fill-klassificering'],
      ['self.loadedAt = Date()', 1, 'laddningstid vid lyckat svar'],
      ['discardExpiredAd()', 1, 'utgång före återbruk'],
    ]],
    [ios + 'AppOpen/AppOpenAdManager.swift', '    public func showAdIfAvailable(', [
      ['discardExpiredAd()', 1, 'utgång före visning'], ['noteCachedAd("presentation_requested")', 1, 'visningsförfrågan'],
    ]],
    [ios + 'AppOpen/AppOpenAdManager.swift', '    public func isAdLoaded(', [['discardExpiredAd()', 1, 'utgång före statusläsning']]],
    [ios + 'AppOpen/AppOpenAdManager.swift', '    public func adDidDismissFullScreenContent(', [
      ['reason: "consumed"', 1, 'förbrukad annons vid stängning'], ['loadedAt = nil', 1, 'nollställd laddningstid vid stängning'],
    ]],
    [ios + 'AppOpen/AppOpenAdManager.swift', '    public func ad(_ ad: FullScreenPresentingAd, didFailToPresentFullScreenContentWithError', [
      ['reason: "presentation_failed"', 1, 'misslyckad visning'], ['reason: "consumed"', 0, 'inte förbrukad vid misslyckad visning'],
      ['loadedAt = nil', 1, 'nollställd laddningstid vid misslyckad visning'],
    ]],
    [ios + 'Banner/BannerExecutor.swift', null, [['reportLoadFailure(error, kind: "banner")', 1, 'en bannerfelkoppling']]],
    [ios + 'Banner/BannerExecutor.swift', '                    didFailToReceiveAdWithError error: Error) {', [
      ['guard bannerView === self.bannerView else { return }\n        reportLoadFailure(error, kind: "banner")', 1, 'bannerfel i felhanteraren efter ägarkontrollen'],
    ]],
    [ios + 'Interstitial/AdInterstitialExecutor.swift', null, [['self.reportLoadFailure(error, kind: "interstitial")', 1, 'en interstitialfelkoppling']]],
    [ios + 'Interstitial/AdInterstitialExecutor.swift', '    func prepareInterstitial(', [
      ['if let error = error {\n                    self.reportLoadFailure(error, kind: "interstitial")', 1, 'interstitialfel i laddningssvaret'],
    ]],
  ],
  android: [
    [droid + 'banner/BannerExecutor.java', null, [['reportLoadFailure(adError);', 1, 'en bannerfelkoppling']]],
    [droid + 'banner/BannerExecutor.java', 'public void onAdFailedToLoad(@NonNull LoadAdError adError) {', [
      ['reportLoadFailure(adError);', 1, 'bannerfel i onAdFailedToLoad (adError finns bara där)'],
    ]],
    [droid + 'banner/BannerExecutor.java', '    public void removeBanner(', [['reportLoadFailure', 0, 'ingen felkoppling i removeBanner']]],
    [droid + 'interstitial/AdInterstitialExecutor.java', null, [['reportLoadFailure(error);', 1, 'en interstitialfelkoppling']]],
    [droid + 'interstitial/AdInterstitialExecutor.java', 'public void onAdFailedToLoad(com.google.android.gms.ads.LoadAdError error) {', [
      ['reportLoadFailure(error);\n                            delegate.onAdFailedToLoad(error);', 1, 'interstitialfel i onAdFailedToLoad'],
    ]],
    [droid + 'appopen/AppOpenAdPlugin.kt', '    fun loadAppOpen(', [
      ['val generation = privacyGeneration', 1, 'generation före schemalagd laddning'],
      ['if (generation != privacyGeneration)', 3, 'generationskontroll i start, lyckat och misslyckat svar'],
    ]],
    [droid + 'appopen/AppOpenAdPlugin.kt', '    fun showAppOpen(', [['generation', 0, 'ingen generationskontroll i visningen']]],
    [droid + 'interstitial/InterstitialAdCallbackAndListeners.kt', '    fun getInterstitialAdLoadCallback(', [
      ['val generation = AdInterstitialExecutor.privacyGeneration', 1, 'generation i laddningssvaret'],
      ['if (generation != AdInterstitialExecutor.privacyGeneration)', 2, 'generationskontroll i lyckat och misslyckat svar'],
    ]],
    [droid + 'rewarded/RewardedAdCallbackAndListeners.kt', '    fun getRewardedAdLoadCallback(', [
      ['val generation = AdRewardExecutor.privacyGeneration', 1, 'generation i laddningssvaret'],
      ['if (generation != AdRewardExecutor.privacyGeneration)', 2, 'generationskontroll i lyckat och misslyckat svar'],
    ]],
    [droid + 'AdMob.java', null, ['getStoredConsentChoices', 'getConsentEligibility', 'discardPrivacyCaches'].map(name => [`public void ${name}(final PluginCall call)`, 1, `en implementation av ${name}`])],
  ],
};

async function verifyPlacements(target, read, missing) {
  const sources = new Map();
  for (const [path, signature, rules] of placements[target]) {
    const name = path.split('/').pop();
    let source = sources.get(path);
    try { if (source === undefined) sources.set(path, source = await read(path)); } catch { missing.push(`${path}: filen saknas`); continue; }
    let text;
    try { text = signature ? scopeText(source, signature, name) : source; } catch (error) { missing.push(`${name}: ${error.message}`); continue; }
    for (const [needle, expected, label] of rules) {
      const found = count(text, needle);
      if (found !== expected) missing.push(`${name}${signature ? ` → ${signature.trim()}` : ''}: ${label} (${found} i stället för ${expected})`);
    }
  }
  // A marker twice in one file means a patch was applied twice.
  for (const [path, source] of sources) {
    const seen = new Map();
    for (const marker of source.match(/\b(?:MRB|LOVABLE)_[A-Z0-9_]+\b/g) || []) seen.set(marker, (seen.get(marker) || 0) + 1);
    for (const [marker, times] of seen) if (times > 1) missing.push(`${path.split('/').pop()}: ${marker} förekommer ${times} gånger (patchen har lagts på dubbelt)`);
  }
}

/**
 * Re-runs the whole patch chain on a copy of the installed plugin. A correctly
 * patched installation is a fixed point: no file may change. Returns the files
 * that did (patches not idempotent, or installed sources not fully patched).
 */
export async function unstableFiles() {
  const tmp = await mkdtemp(join(tmpdir(), 'mrb-admob-'));
  try {
    const copy = join(tmp, 'node_modules/@capacitor-community/admob');
    for (const part of ['ios/Sources', 'android/src', 'package.json']) await cp(resolve(root, part), join(copy, part), { recursive: true });
    const hashes = async () => {
      const out = new Map();
      for (const entry of await readdir(copy, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = join(entry.parentPath, entry.name);
        out.set(file.slice(copy.length + 1), createHash('sha256').update(await readFile(file)).digest('hex'));
      }
      return out;
    };
    const before = await hashes();
    const pkg = JSON.parse(await readFile(resolve('package.json'), 'utf8'));
    for (const step of pkg.scripts.postinstall.split('&&').map(part => part.trim().split(/\s+/))) {
      if (step[0] !== 'node' || !/^scripts\/patch-admob-[\w-]+\.js$/.test(step[1])) throw new Error(`Okänt patchsteg: ${step.join(' ')}`);
      execFileSync(process.execPath, [resolve(step[1]), ...step.slice(2)], { cwd: tmp, stdio: 'pipe' });
    }
    const after = await hashes();
    return [...after].filter(([file, hash]) => before.get(file) !== hash).map(([file]) => file);
  } finally { await rm(tmp, { recursive: true, force: true }); }
}

export async function verify(target, read = path => readFile(resolve(root, path), 'utf8')) {
  const missing = [];
  for (const [path, needles] of checks[target]) {
    let source;
    try { source = await read(path); } catch { missing.push(`${path}: filen saknas`); continue; }
    for (const [needle, label] of needles) if (!source.includes(needle)) missing.push(`${path}: ${label}`);
  }
  // Android registers @PluginMethod methods only when annotated.
  if (target === 'android' && !missing.length) {
    const src = await read('android/src/main/java/com/getcapacitor/community/admob/AdMob.java');
    for (const name of ['getStoredConsentChoices', 'getConsentEligibility', 'discardPrivacyCaches']) {
      if (!new RegExp(`@PluginMethod\\s+public void ${name}\\(`).test(src)) missing.push(`AdMob.java: @PluginMethod för ${name}`);
    }
  }
  if (target === 'android') {
    try {
      const executor = await read(rewardedAndroid + 'AdRewardExecutor.java');
      for (const event of ['Showed', 'FailedToShow', 'Dismissed']) {
        if (new RegExp(`RewardAdPluginEvents\\.${event}\\b`).test(executor)) {
          missing.push(`AdRewardExecutor.java: privat fält RewardAdPluginEvents.${event}; använd INSTANCE.get${event}()`);
        }
      }
      const events = await read(rewardedAndroid + 'RewardAdPluginEvents.kt');
      if (!/object\s+RewardAdPluginEvents\b/.test(events)) missing.push('RewardAdPluginEvents.kt: Kotlin object saknas');
      for (const event of ['Showed', 'FailedToShow', 'Dismissed']) {
        if (!new RegExp(`override\\s+val\\s+${event}\\b`).test(events)) {
          missing.push(`RewardAdPluginEvents.kt: publik getter get${event}() kan inte verifieras`);
        }
      }
    } catch {
      missing.push('Rewarded: Java-executor eller Kotlin-händelse-API saknas');
    }
  }
  await verifyPlacements(target, read, missing);
  return missing;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const missing = await verify(platform);
  if (missing.length) {
    console.error(`\n✖ AdMob-patchar saknas för ${platform}. Bygg INTE appen.\n`);
    for (const m of missing) console.error(`  - ${m}`);
    console.error(`\nKör "npm run cap:sync:${platform}" igen (inte "npx cap sync") och kontrollera felen ovan.\n`);
    process.exit(1);
  }
  let unstable;
  try { unstable = await unstableFiles(); } catch (error) { unstable = [`patchkedjan kunde inte köras om: ${error.message.split('\n')[0]}`]; }
  if (unstable.length) {
    console.error('\n✖ AdMob-patcharna är inte stabila: en ny körning ändrar redan patchade filer. Bygg INTE appen.\n');
    for (const file of unstable) console.error(`  - ${file}`);
    process.exit(1);
  }
  console.log(`✔ AdMob-patchar, placeringar och upprepad patchning verifierade (${platform}).`);
}
