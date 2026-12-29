const fs = require('fs');
const path = require('path');
const settings = require(fs.existsSync(path.join(__dirname, 'server_settings.local.js')) ?
	'./server_settings.local.js' : './server_settings.js');

const https = require('https');
const mongodb = require('mongodb');
const crypto = require('crypto');

const log4js = require('log4js');
log4js.configure('server_log.json');
const logger = log4js.getLogger('pg0_server');

const fetch = async function (url, init) {
	const {default: fetch} = await import('node-fetch');
	return await fetch(url, init);
};

let client = null;
let db = null;

async function getDB() {
	if (db) {
		return db;
	}
	client = new mongodb.MongoClient(settings.dbOption, {
		maxPoolSize: 20,
		minPoolSize: 5,
		connectTimeoutMS: 5000,
		socketTimeoutMS: 30000
	});
	await client.connect();

	db = client.db('pg0');
	if (!db) {
		throw new Error('MongoDB is not connected');
	}
	return db;
}

async function getScriptFromKeyword(keyword) {
	let cid = keyword;
	const regex = /^https?:\/\/.*?[?&]cid=([^&#]+)/;
	const match = keyword.match(regex);
	if (match) {
		cid = match[1];
	}
	try {
		const db = await getDB();
		const doc = await db.collection('script').findOne({cid: cid});
		if (!doc) {
			return null;
		}
		return [listItem(doc)];
	} catch (error) {
		logger.error(error);
	}
	return null;
}

const MAX_TAGS = 3;
// A server_settings.local.js written before tags existed has no list; use the sample's.
const scriptTags = (Array.isArray(settings.tags) && settings.tags.length) ?
	settings.tags : require('./server_settings.js').tags;

function listItem(doc) {
	return {cid: doc.cid, name: doc.name, author: doc.author, updateTime: doc.updateTime, private: doc.private,
		tags: Array.isArray(doc.tags) ? doc.tags : []};
}

// Returns the trimmed, deduplicated tag list, or null when the value is not a valid one.
function normalizeTags(value) {
	if (value === undefined || value === null) {
		return [];
	}
	if (!Array.isArray(value)) {
		return null;
	}
	const ret = [];
	for (const v of value) {
		if (typeof v !== 'string') {
			return null;
		}
		const tag = v.trim();
		if (!scriptTags.includes(tag)) {
			return null;
		}
		if (!ret.includes(tag)) {
			ret.push(tag);
		}
	}
	if (ret.length > MAX_TAGS) {
		return null;
	}
	return ret;
}

// 'other' also matches scripts saved without tags.
function tagCondition(tag) {
	if (!tag) {
		return null;
	}
	if (tag === 'other') {
		return {$or: [{tags: 'other'}, {tags: {$exists: false}}, {tags: {$size: 0}}]};
	}
	return {tags: tag};
}

function keywordConditions(keyword) {
	return keyword.split(/\s+/).filter(Boolean).slice(0, 10).map(function(d) {
		return {keyword: new RegExp(d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')};
	});
}

const SORT_ORDERS = {
	popular: {showCount: -1, updateTime: -1},
	new: {updateTime: -1}
};

// Parses the list query; sends a 400 and returns null for an unknown tag or sort.
function parseListQuery(req, res) {
	const skip = parseInt(req.query.skip || 0) || 0;
	let count = parseInt(req.query.count || settings.listCount) || settings.listCount;
	if (count < 0) {
		count = settings.listCount;
	}
	if (count > settings.maxCount) {
		count = settings.maxCount;
	}
	const tag = String(req.query.tag || '');
	if (tag && !scriptTags.includes(tag)) {
		res.status(400).json({type: 'tag', allowed: scriptTags});
		return null;
	}
	const sort = String(req.query.sort || 'popular');
	if (!SORT_ORDERS[sort]) {
		res.status(400).json({type: 'sort', allowed: Object.keys(SORT_ORDERS)});
		return null;
	}
	return {skip: skip, count: count, uuid: req.query.uuid, tag: tag, mine: req.query.mine === '1', sort: sort};
}

function withConditions(base, conds) {
	return conds.length ? Object.assign({$and: conds}, base) : base;
}

// A private script shows its code only with its edit password: the editor
// sends the same crc32 it saves (?password=). Apps run the program without
// it (app_server.js). A script saved without a password has nothing to ask.
function readable(doc, req) {
	if (!doc || !doc.private || doc.password === undefined || doc.password === null || doc.password === '') {
		return true;
	}
	return req.query.password !== undefined && String(req.query.password) === String(doc.password);
}

function clientAddress(req) {
	return (req.headers['x-forwarded-for'] ||
		(req.connection && req.connection.remoteAddress) ||
		(req.socket && req.socket.remoteAddress));
}

// A script opened (in the editor or as an app) by an address other than the
// last one counts as shown once more, for the popular order of the list.
async function countShow(db, doc, req) {
	const prev = clientAddress(req);
	if (prev !== doc.prev) {
		await db.collection('script').updateOne({cid: doc.cid}, {$set: {
			showCount: (doc.showCount || 0) + 1,
			prev: prev,
		}});
	}
}

// Two modes: the caller's own scripts, private ones included, newest first (mine),
// or everyone's public scripts, optionally of one genre, in the requested order.
async function listScripts(q, conds) {
	const db = await getDB();
	const tagCond = tagCondition(q.tag);
	if (tagCond) {
		conds = conds.concat([tagCond]);
	}
	const cursor = q.mine ?
		db.collection('script').find(withConditions({uuid: q.uuid}, conds)).sort(SORT_ORDERS.new) :
		db.collection('script').find(withConditions({private: {$ne: 1}}, conds)).sort(SORT_ORDERS[q.sort]);
	const ret = [];
	for await (const doc of cursor.limit(q.count).skip(q.skip)) {
		ret.push(listItem(doc));
	}
	return ret;
}

const express = require('express');
const app = express();
// https only when a port is set for it
const server = settings.httpsPort ? https.createServer({
	key:  fs.readFileSync(settings.key),
	cert: fs.readFileSync(settings.cert)
}, app) : null;

app.disable('x-powered-by');
app.use(log4js.connectLogger(logger));
app.use(express.json({
	limit: '1mb'
}));
// Cross-origin callers are the origins listed in the settings; any other
// origin gets no CORS headers (same-origin use needs none).
const allowOrigins = Array.isArray(settings.allowOrigins) ? settings.allowOrigins : [];
app.use(function (req, res, next) {
	if (req.headers.origin && allowOrigins.includes(req.headers.origin)) {
		res.header('Access-Control-Allow-Origin', req.headers.origin);
		res.header('Vary', 'Origin');
		res.header('Access-Control-Allow-Headers', 'X-Requested-With, X-HTTP-Method-Override, Content-Type, Accept');
		res.header('Access-Control-Allow-Methods', 'POST, GET, PUT, DELETE, OPTIONS');
		res.header('Access-Control-Allow-Credentials', true);
		res.header('Access-Control-Max-Age', '86400');
	}

	// The pages may be framed by this site only (the AI page embeds /dev/).
	res.header('Content-Security-Policy', "upgrade-insecure-requests; frame-ancestors 'self'");
	res.header('X-Frame-Options', 'SAMEORIGIN');
	res.header('X-Content-Type-Options', 'nosniff');
	res.header('X-XSS-Protection', '1; mode=block');
	res.header('Expect-CT', 'max-age=7776000, enforce');
	res.header('Referrer-Policy', 'no-referrer-when-downgrade');
	next();
});
// Apps (/app/?cid=...): a stored script compiled for the page that only runs
// it, see app_server.js. The page itself is sent from here, with the program's
// name in its title (app/index.html is not under public/, so that a web
// server in front cannot send it as it is).
require('./app_server.js')(app, {getDB: getDB, logger: logger, countShow: countShow});

app.use('/', express.static('public'));

// AI agent API (/api/agent/v1): program execution and script storage, see agent_api.js
require('./agent_api.js')(app, {getDB: getDB, addHistory: addHistory, logger: logger, tags: scriptTags, normalizeTags: normalizeTags});

app.options('*', function (req, res) {
	res.sendStatus(200);
});

// Code of a stored script, for #import("cid:<cid>") of the editor and the Windows version.
app.get('/api/script/import/:cid', async (req, res) => {
	try {
		const db = await getDB();
		const doc = await db.collection('script').findOne({cid: req.params.cid});
		if (!doc) {
			return res.status(404).send('Not found.');
		}
		if (!readable(doc, req)) {
			return res.status(401).send('Unauthorized.');
		}
		res.type('text/plain; charset=utf-8').send(String(doc.code || ''));
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

app.get('/api/script', async (req, res) => {
	const q = parseListQuery(req, res);
	if (!q) {
		return;
	}
	try {
		res.json(await listScripts(q, []));
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

app.get('/api/script/:keyword', async (req, res) => {
	const r = await getScriptFromKeyword(req.params.keyword);
	if (r) {
		res.json(r);
		return;
	}
	const q = parseListQuery(req, res);
	if (!q) {
		return;
	}
	try {
		res.json(await listScripts(q, keywordConditions(req.params.keyword)));
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

app.get('/api/script/item/:cid', async (req, res) => {
	try {
		const db = await getDB();
		const doc = await db.collection('script').findOne({cid: req.params.cid});
		if (!doc) {
			return res.status(404).send('Not found.');
		}
		if (!readable(doc, req)) {
			return res.status(401).send('Unauthorized.');
		}
		await countShow(db, doc, req);
		delete doc._id;
		delete doc.ipaddr;
		delete doc.password;
		delete doc.keyword;
		delete doc.uuid;
		delete doc.showCount;
		delete doc.prev;
		res.json(doc);
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

app.get('/api/script/history/:cid', async (req, res) => {
	const skip = parseInt(req.query.skip || 0);
	let count = parseInt(req.query.count || settings.listCount);
	if (count < 0) {
		count = settings.listCount;
	}
	if (count > settings.maxCount) {
		count = settings.maxCount;
	}
	try {
		const db = await getDB();
		const ret = [];
		// The current version heads the list, so skip and count run over it and the older versions as one list.
		let historySkip = skip;
		let historyCount = count;
		const cdoc = await db.collection('script').findOne({cid: req.params.cid});
		if (cdoc) {
			if (skip === 0) {
				ret.push({cid: cdoc.cid, name: cdoc.name, author: cdoc.author, memo: cdoc.memo, tags: Array.isArray(cdoc.tags) ? cdoc.tags : [], updateTime: cdoc.updateTime});
				historyCount--;
			} else {
				historySkip--;
			}
		}
		// A limit of 0 would mean no limit.
		if (historyCount > 0) {
			const cursor = db.collection('script_history').find({cid: req.params.cid}).sort({updateTime: -1}).limit(historyCount).skip(historySkip);
			for await (const doc of cursor) {
				ret.push({cid: doc.cid, name: doc.name, author: doc.author, memo: doc.memo, tags: Array.isArray(doc.tags) ? doc.tags : [], updateTime: doc.updateTime});
			}
		}
		res.json(ret);
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

app.get('/api/script/item/:cid/:time', async (req, res) => {
	try {
		const db = await getDB();
		let doc = await db.collection('script_history').findOne({cid: req.params.cid, updateTime: parseInt(req.params.time)});
		if (!doc) {
			doc = await db.collection('script').findOne({cid: req.params.cid, updateTime: parseInt(req.params.time)});
			if (!doc) {
				return res.status(404).send('Not found.');
			}
		}
		// (the password of the script as it is now opens its old versions too)
		const current = await db.collection('script').findOne({cid: req.params.cid});
		if (!readable(current || doc, req)) {
			return res.status(401).send('Unauthorized.');
		}
		delete doc._id;
		delete doc.ipaddr;
		delete doc.password;
		delete doc.keyword;
		delete doc.uuid;
		delete doc.showCount;
		delete doc.prev;
		res.json(doc);
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

app.post('/api/script', async (req, res) => {
	if (req.body.name && req.body.name.length > settings.nameLength) {
		return res.status(413).json({type: 'name', max: settings.nameLength});
	}
	if (req.body.author && req.body.author.length > settings.authorLength) {
		return res.status(413).json({type: 'author', max: settings.authorLength});
	}
	const tags = normalizeTags(req.body.tags);
	if (tags === null) {
		return res.status(400).json({type: 'tags', allowed: scriptTags, max: MAX_TAGS});
	}

	let newCid = crypto.randomUUID();
	const time = new Date().getTime();

	try {
		const db = await getDB();
		if (!req.body.private) {
			const checkDoc = await db.collection('script').findOne({name: req.body.name, private: {$ne: 1}});
			if (checkDoc) {
				return res.status(409).send('Conflict.');
			}
		}
		while(true) {
			const doc = await db.collection('script').findOne({cid: newCid});
			if (!doc) {
				break;
			}
			newCid = crypto.randomUUID();
		}
		await db.collection('script').insertOne({
			cid: newCid,
			name: req.body.name,
			type: req.body.type,
			author: req.body.author,
			password: req.body.password,
			memo: req.body.memo,
			uuid: req.body.uuid,
			private: req.body.private,
			tags: tags,
			code: req.body.code,
			speed: req.body.speed,
			keyword: req.body.name + ' ' + req.body.author,
			createTime: time,
			updateTime: time,
			showCount: 0,
			ipaddr: (req.headers['x-forwarded-for'] ||
				(req.connection && req.connection.remoteAddress) ||
				(req.socket && req.socket.remoteAddress)),
		});
		res.send({cid: newCid});
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

app.put('/api/script/:cid', async (req, res) => {
	if (req.body.name && req.body.name.length > settings.nameLength) {
		return res.status(413).json({type: 'name', max: settings.nameLength});
	}
	if (req.body.author && req.body.author.length > settings.authorLength) {
		return res.status(413).json({type: 'author', max: settings.authorLength});
	}
	const tags = normalizeTags(req.body.tags);
	if (tags === null) {
		return res.status(400).json({type: 'tags', allowed: scriptTags, max: MAX_TAGS});
	}

	try {
		const db = await getDB();
		let checkDoc = await db.collection('script').findOne({cid: req.params.cid});
		if (!checkDoc) {
			return res.status(404).send('Not found.');
		}
		if (checkDoc.password !== req.body.password) {
			return res.status(401).send('Unauthorized.');
		}
		if (!req.body.private) {
			checkDoc = await db.collection('script').findOne({cid: {$ne: req.params.cid}, name: req.body.name, private: {$ne: 1}});
			if (checkDoc) {
				return res.status(409).send('Conflict.');
			}
		}
		await addHistory(req.params.cid);
		await db.collection('script').updateOne({cid: req.params.cid}, {$set: {
			name: req.body.name,
			type: req.body.type,
			author: req.body.author,
			memo: req.body.memo,
			uuid: req.body.uuid,
			private: req.body.private,
			tags: tags,
			code: req.body.code,
			speed: req.body.speed,
			keyword: req.body.name + ' ' + req.body.author,
			updateTime: new Date().getTime(),
			ipaddr: (req.headers['x-forwarded-for'] ||
				(req.connection && req.connection.remoteAddress) ||
				(req.socket && req.socket.remoteAddress)),
		}});
		res.sendStatus(200);
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

app.delete('/api/script/:cid', async (req, res) => {
	try {
		const db = await getDB();
		const checkDoc = await db.collection('script').findOne({cid: req.params.cid});
		if (!checkDoc) {
			return res.status(404).send('Not found.');
		}
		if (checkDoc.password !== req.body.password) {
			return res.status(401).send('Unauthorized.');
		}
		await addHistory(req.params.cid);
		await db.collection('script').deleteOne({cid: req.params.cid});
		res.sendStatus(200);
	} catch (error) {
		logger.error(error);
		return res.status(500).send('Internal Server Error.');
	}
});

async function addHistory(cid) {
	if (await diffHistory(cid)) {
		return;
	}
	try {
		const db = await getDB();
		const doc = await db.collection('script').findOne({cid: cid});
		if (doc) {
			delete doc._id;
			await db.collection('script_history').insertOne(doc);
		}
	} catch (error) {
		logger.error(error);
	}
}

async function diffHistory(cid) {
	let ret = false;
	try {
		const db = await getDB();
		const doc1 = await db.collection('script').findOne({cid: cid});
		if (doc1) {
			const cursor = db.collection('script_history').find({cid: cid}).sort({updateTime: -1}).limit(1);
			if (cursor) {
				const doc2 = await cursor.next();
				if (doc2) {
					if (doc1.name === doc2.name &&
						doc1.type === doc2.type &&
						doc1.author === doc2.author &&
						doc1.password === doc2.password &&
						doc1.memo === doc2.memo &&
						doc1.code === doc2.code &&
						doc1.speed === doc2.speed &&
						JSON.stringify(doc1.tags || []) === JSON.stringify(doc2.tags || [])) {
						ret = true;
					}
				}
			}
		}
	} catch (error) {
		logger.error(error);
	}
	return ret;
}

// Every address of the machine when no host is set
const host = settings.host || undefined;
if (server) {
	server.listen(settings.httpsPort, host, () => logger.info(`https Listening on ${host || '*'}:${settings.httpsPort}...`));
}
const httpServer = app.listen(settings.httpPort, host, () => logger.info(`http Listening on ${host || '*'}:${settings.httpPort}...`));

// lib/net.pg0: rooms where copies of one stored script pass values (WebSocket /api/net), see net_server.js
require('./net_server.js')([server, httpServer].filter(Boolean), {getDB: getDB, logger: logger, settings: settings.net, allowOrigins: allowOrigins});
