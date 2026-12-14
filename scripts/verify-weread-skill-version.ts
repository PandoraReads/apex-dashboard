/**
 * WeRead gateway skill-version self-heal.
 *
 * History: the gateway enforces a minimum `skill_version` and bumped it twice
 * (1.0.3→1.0.4 in 2026-07, 1.0.4→1.0.5 in 2026-10). Each bump made every
 * weread widget show "微信读书 Skill 需要升级" until a plugin release shipped a
 * new constant. The client now parses the version the gateway asks for out of
 * `upgrade_info`, adopts it for the app session, and retries the request.
 *
 * Covers:
 * - parseSkillVersionHint: version fields, semver inside a prose message,
 *   garbage/prose without a version, non-string shapes → null.
 * - request(): upgrade hint with a version → one retry with the adopted
 *   version in the body, then success; the learned version sticks for the
 *   session (subsequent calls send it first try).
 * - request(): hint WITHOUT a parseable version → throws UPGRADE_REQUIRED
 *   carrying the official message.
 *
 * Run: `npm run test:weread-skill-version`
 */
import { strict as assert } from 'node:assert';
import { __stubRequestUrl } from './obsidian-stub';
import {
	parseSkillVersionHint,
	resetLearnedSkillVersionForTests,
	sharedWereadClient,
} from '../src/weread-service';

// ---------- 1. parseSkillVersionHint ----------
assert.equal(parseSkillVersionHint({ version: '1.0.6' }), '1.0.6', 'version field');
assert.equal(parseSkillVersionHint({ skill_version: '2.1' }), '2.1', 'skill_version field (two segments)');
assert.equal(parseSkillVersionHint({ latest_version: '1.10.3' }), '1.10.3', 'latest_version field');
assert.equal(parseSkillVersionHint({ target_version: '3.0.0' }), '3.0.0', 'target_version field');
assert.equal(
	parseSkillVersionHint({ message: '请升级至 1.0.6 及以上版本后重试' }),
	'1.0.6',
	'semver extracted from prose message',
);
assert.equal(parseSkillVersionHint('1.0.7'), '1.0.7', 'bare version string');
assert.equal(
	parseSkillVersionHint({ message: 'skill is too old, please update' }),
	null,
	'prose without a version → null',
);
assert.equal(parseSkillVersionHint({ message: 'call support at 400-800-1234 x2' }), null, 'non-semver digits → null');
// A date in the prose must not yield a mid-number "version" (2026.10.15 →
// 026.10.15 was a real hazard before the digit-fence).
assert.equal(parseSkillVersionHint({ message: '维护公告：2026.10.15 停机' }), null, 'a date token is not a version');
assert.equal(parseSkillVersionHint({ message: 'v1.2 released 2026.10.15' }), '1.2', 'a fenced version wins over a date');
assert.equal(parseSkillVersionHint({}), null, 'empty object → null');
assert.equal(parseSkillVersionHint(42), null, 'number → null');
assert.equal(parseSkillVersionHint(null), null, 'null → null');
// `upgrade_info.message` is remote data: anything that is not a strict semver
// shape after trimming must never be adopted.
assert.equal(parseSkillVersionHint({ version: '1.0.6; DROP TABLE' }), null, 'version field with trailing junk → null');
assert.equal(parseSkillVersionHint({ version: ' latest ' }), null, 'prose in version field → null');
console.log('parseSkillVersionHint: PASS');

// ---------- 2. request() adopts the gateway-declared version and retries ----------
interface RecordedCall { body: Record<string, unknown>; }

interface StubResponse { status: number; text: string }

const calls: RecordedCall[] = [];
const gateway = (respond: (call: RecordedCall) => StubResponse): void => {
	const impl = async (opts: unknown): Promise<StubResponse> => {
		const raw = (opts as { body?: string }).body ?? '{}';
		const body = JSON.parse(raw) as Record<string, unknown>;
		const call: RecordedCall = { body };
		calls.push(call);
		return respond(call);
	};
	__stubRequestUrl(impl);
};

const shelfPayload = { books: [] };

async function main(): Promise<void> {
resetLearnedSkillVersionForTests();
calls.length = 0;
gateway((call) => {
	const version = call.body['skill_version'];
	if (version === '1.0.7') return { status: 200, text: JSON.stringify(shelfPayload) };
	return { status: 200, text: JSON.stringify({ upgrade_info: { message: '请升级至 1.0.7 及以上版本' } }) };
});
const client = sharedWereadClient('wrk-test-heal');
client.clearCache();
await client.fetchShelf();
assert.equal(calls.length, 2, 'upgrade hint triggers exactly one retry');
assert.equal(calls[0]?.body['skill_version'], '1.0.6', 'first attempt sends the bundled version');
assert.equal(calls[1]?.body['skill_version'], '1.0.7', 'retry sends the adopted version');
console.log('adopt-and-retry: PASS');

// ---------- 3. the learned version sticks for the session ----------
calls.length = 0;
gateway(() => ({ status: 200, text: JSON.stringify(shelfPayload) }));
client.clearCache();
await client.fetchNotebooks();
assert.equal(calls.length, 1, 'no second upgrade round-trip once learned');
assert.equal(calls[0]?.body['skill_version'], '1.0.7', 'subsequent calls send the learned version first try');
console.log('session stickiness: PASS');

// ---------- 4. hint without a version → UPGRADE_REQUIRED with message ----------
resetLearnedSkillVersionForTests();
calls.length = 0;
gateway(() => ({ status: 200, text: JSON.stringify({ upgrade_info: { message: 'skill 已下线，请更新插件' } }) }));
client.clearCache();
await assert.rejects(
	() => client.fetchShelf(),
	/UPGRADE_REQUIRED:skill 已下线/,
	'unparseable hint surfaces the official message',
);
console.log('unparseable hint: PASS');

// ---------- 5. repeated hints never loop forever ----------
resetLearnedSkillVersionForTests();
calls.length = 0;
gateway((call) => ({ status: 200, text: JSON.stringify({ upgrade_info: { version: '9.9.9' } }) }));
client.clearCache();
await assert.rejects(
	() => client.fetchShelf(),
	/UPGRADE_REQUIRED/,
	'a gateway that keeps demanding versions fails bounded, not forever',
);
assert.ok(calls.length <= 3, `attempts bounded by MAX_RETRIES (got ${calls.length})`);
console.log('bounded adoption: PASS');

// ---------- 6. a payload-CARRYING notice is non-blocking ----------
// Observed live (2026-12): with 1.0.6 out and the plugin still on 1.0.5,
// the gateway returned upgrade_info ALONGSIDE the full shelf. The reply must
// be consumed (no retry, no error) and the version adopted for the session.
{
	resetLearnedSkillVersionForTests();
	calls.length = 0;
	gateway(() => ({
		status: 200,
		text: JSON.stringify({ upgrade_info: { version: '1.0.8' }, books: [{ bookId: 'live', title: 'Live book' }] }),
	}));
	const healing = sharedWereadClient('wrk-test-heal');
	healing.clearCache();
	const books = await healing.fetchShelf();
	assert.equal(books.length, 1, 'payload returned despite the upgrade notice');
	assert.equal(books[0]?.title, 'Live book', 'the data is the real payload');
	assert.equal(calls.length, 1, 'no retry: the notice rode along with data');
	// The hint is still adopted for the session.
	calls.length = 0;
	await healing.fetchNotebooks();
	assert.equal(calls[0]?.body['skill_version'], '1.0.8', 'declared version adopted for the next call');
	console.log('non-blocking notice: PASS');
}

resetLearnedSkillVersionForTests();
__stubRequestUrl(null);
console.log('All weread skill-version checks passed.');
}

void main();
