"use strict";

// Where the images of the screen are: next to this script, whichever page
// loads it (the editor at /dev/, the app page at /app/, the admin pages).
// var: the editor loads the script again on every run.
var _screenImageDir = (document.currentScript && document.currentScript.src) ?
	new URL('image/', document.currentScript.src).href : 'lib/image/';

ScriptExec.lib['startscreen'] = async function(ei, param, ret) {
	if (param.length < 2) {
		return -2;
	}
	ScriptExec.lib['$oscillators'] = [];
	ScriptExec.lib['$offscreen_flag'] = 0;
	ScriptExec.lib['$image'] = [];
	if (ScriptExec.lib['$audio_ctx']) {
		ScriptExec.lib['$audio_ctx'].close();
		ScriptExec.lib['$audio_ctx'] = null;
	}
	ScriptExec.lib['$audio_ctx'] = new (window.AudioContext || window.webkitAudioContext)();

	const str = localStorage.getItem('pg0_screen');
	if (str) {
		ScriptExec.lib['$op'] = JSON.parse(str);
	} else {
		ScriptExec.lib['$op'] = {};
	}

	// Touch events. The touches of the screen are followed by identifier: a
	// touch is one from its touchstart on the screen to its touchend or
	// touchcancel (changedTouches), and the points of inTouch() are these
	// touches where e.touches last put them. A touch that began outside the
	// screen (on the margin around it) is listed by every touch event but is
	// not one of them, and a touch that an event no longer lists is dropped.
	ScriptExec.lib['$touch'] = {x: 0, y: 0, touch: 0, button: 0, pos: []};
	const _touches = new Map();
	const _touchUpdate = function(e) {
		const rect = document.getElementById('lib-screen').getBoundingClientRect();
		const point = function(t) {
			return {
				x: (t.clientX - rect.left) / ScriptExec.lib['$scale'],
				y: (t.clientY - rect.top) / ScriptExec.lib['$scale']
			};
		};
		if (e.type === 'touchstart') {
			for (const t of e.changedTouches) {
				_touches.set(t.identifier, point(t));
			}
		} else if (e.type === 'touchend' || e.type === 'touchcancel') {
			for (const t of e.changedTouches) {
				_touches.delete(t.identifier);
			}
		}
		const listed = new Set();
		for (const t of e.touches) {
			listed.add(t.identifier);
			if (_touches.has(t.identifier)) {
				_touches.set(t.identifier, point(t));
			}
		}
		for (const id of Array.from(_touches.keys())) {
			if (!listed.has(id)) {
				_touches.delete(id);
			}
		}
		const pos = Array.from(_touches.values());
		ScriptExec.lib['$touch'].pos = pos;
		if (pos.length > 0) {
			ScriptExec.lib['$touch'].x = pos[0].x;
			ScriptExec.lib['$touch'].y = pos[0].y;
		}
		ScriptExec.lib['$touch'].touch = (pos.length > 0) ? 1 : 0;
		return pos.length;
	};
	const _mouseDown = function(e) {
		_screenResumeAudio();
		if (e.touches) {
			e.preventDefault();
			_touchUpdate(e);
			ScriptExec.lib['$touch'].button = 0;
			document.addEventListener('touchmove', _mouseMove, false);
			['touchend', 'touchcancel'].forEach(function(event) {
				document.addEventListener(event, _mouseUp, false);
			});
			return;
		}
		_mouseMove(e);
		ScriptExec.lib['$touch'].touch = 1;
		ScriptExec.lib['$touch'].button = e.button ? e.button : 0;
		document.addEventListener('mousemove', _mouseMove, false);
		['mouseup', 'mouseleave'].forEach(function(event) {
			document.addEventListener(event, _mouseUp, false);
		});
	};
	const _mouseMove = function(e) {
		e.preventDefault();
		if (e.touches) {
			_touchUpdate(e);
			return;
		}
		const rect = document.getElementById('lib-screen').getBoundingClientRect();
		ScriptExec.lib['$touch'].x = (e.x - rect.left) / ScriptExec.lib['$scale'];
		ScriptExec.lib['$touch'].y = (e.y - rect.top) / ScriptExec.lib['$scale'];
		ScriptExec.lib['$touch'].pos = [{x: ScriptExec.lib['$touch'].x, y: ScriptExec.lib['$touch'].y}];
	};
	const _mouseUp = function(e) {
		e.preventDefault();
		if (e.touches) {
			if (_touchUpdate(e) > 0) {
				return;
			}
			ScriptExec.lib['$touch'].button = 0;
			document.removeEventListener('touchmove', _mouseMove, false);
			['touchend', 'touchcancel'].forEach(function(event) {
				document.removeEventListener(event, _mouseUp, false);
			});
			return;
		}
		ScriptExec.lib['$touch'].touch = 0;
		ScriptExec.lib['$touch'].button = 0;
		document.removeEventListener('mousemove', _mouseMove, false);
		['mouseup', 'mouseleave'].forEach(function(event) {
			document.removeEventListener(event, _mouseUp, false);
		});
	};

	// Key events
	ScriptExec.lib['$key'] = [];
	ScriptExec.lib['$keyCodes'] = {};
	if (!ScriptExec.lib['$show']) {
		document.addEventListener('keydown', _screenKeyDown, false);
		document.addEventListener('keyup', _screenKeyUp, false);
		window.addEventListener('blur', _screenKeyClear, false);
		document.addEventListener('visibilitychange', _screenKeyClear, false);
	}

	let back = document.getElementById('lib-screen-back');
	if (!back) {
		back = document.createElement('div');
		back.setAttribute('id', 'lib-screen-back');
		back.setAttribute('oncontextmenu', 'return false;');
		back.style.zIndex = 500;
		back.style.backgroundColor = '#f1f3f4';
		back.style.position = 'fixed';
		back.style.left = '0';
		back.style.top = '0';
		back.style.width = '100%';
		back.style.height = '100%';
		const pt = {x: 0, y: 0, resize_nw: false, resize_se: false, resize_sw: false};
		const backTouchstart = function(e) {
			if (e.target === back) {
				e.preventDefault();
			}
			if (back.classList.contains('icon')) {
				const rect = back.getBoundingClientRect();
				pt.x = ((e.x !== undefined) ? e.x : e.touches[0].clientX) - rect.left;
				pt.y = ((e.y !== undefined) ? e.y : e.touches[0].clientY) - rect.top;
				pt.resize_nw = (pt.x <= 10 && pt.y <= 10);
				pt.resize_sw = (pt.x <= 10 && pt.y >= rect.height - 10);
				pt.resize_se = (pt.x >= rect.width - 10 && pt.y >= rect.height - 10);
				if (e.target === back || pt.resize_nw || pt.resize_sw || pt.resize_se) {
					if (e.type === 'mousedown') {
						document.addEventListener('mousemove', backTouchMove, false);
						['mouseup', 'mouseleave'].forEach(function(event) {
							document.addEventListener(event, backMouseEnd, false);
						});
					} else {
						document.addEventListener('touchmove', backTouchMove, false);
						['touchend', 'touchcancel'].forEach(function(event) {
							document.addEventListener(event, backTouchEnd, false);
						});
					}
				}
			}
		};
		back.addEventListener('mousemove', function(e) {
			back.style.cursor = 'auto';
			if (back.classList.contains('icon')) {
				const rect = back.getBoundingClientRect();
				const x = e.x - rect.left;
				const y = e.y - rect.top;
				const resize_nw = (x <= 10 && y <= 10);
				const resize_sw = (x <= 10 && y >= rect.height - 10);
				const resize_se = (x >= rect.width - 10 && y >= rect.height - 10);
				if (resize_nw) {
					back.style.cursor = 'nw-resize';
				} else if (resize_sw) {
					back.style.cursor = 'sw-resize';
				} else if (resize_se) {
					back.style.cursor = 'se-resize';
				}
			}
		}, false);
		back.addEventListener('mousedown', backTouchstart, false);
		back.addEventListener('touchstart', backTouchstart, false);
		const backTouchMove = function(e) {
			e.preventDefault();
			if (pt.resize_nw) {
				const rect = back.getBoundingClientRect();
				const left = ((e.x !== undefined) ? e.x : e.touches[0].clientX);
				const top = ((e.y !== undefined) ? e.y : e.touches[0].clientY);
				let width = (rect.left - ((e.x !== undefined) ? e.x : e.touches[0].clientX) + rect.width);
				if (width < 90) {
					width = 90;
				}
				let height = (rect.top - ((e.y !== undefined) ? e.y : e.touches[0].clientY) + rect.height);
				if (height < 90) {
					height = 90;
				}
				back.style.left = left + 'px';
				back.style.top = top + 'px';
				back.style.width = width + 'px';
				back.style.height = height + 'px';
				back.setAttribute('icon-left', left + 'px');
				back.setAttribute('icon-top', top + 'px');
				back.setAttribute('icon-width', width + 'px');
				back.setAttribute('icon-height', height + 'px');
			} else if (pt.resize_sw) {
				const rect = back.getBoundingClientRect();
				const left = ((e.x !== undefined) ? e.x : e.touches[0].clientX);
				let width = (rect.left - ((e.x !== undefined) ? e.x : e.touches[0].clientX) + rect.width);
				if (width < 90) {
					width = 90;
				}
				let height = (((e.y !== undefined) ? e.y : e.touches[0].clientY) - rect.top) + 1;
				if (height < 90) {
					height = 90;
				}
				back.style.left = left + 'px';
				back.style.width = width + 'px';
				back.style.height = height + 'px';
				back.setAttribute('icon-left', left + 'px');
				back.setAttribute('icon-width', width + 'px');
				back.setAttribute('icon-height', height + 'px');
			} else if (pt.resize_se) {
				const rect = back.getBoundingClientRect();
				let width = (((e.x !== undefined) ? e.x : e.touches[0].clientX) - rect.left) + 1;
				if (width < 90) {
					width = 90;
				}
				let height = (((e.y !== undefined) ? e.y : e.touches[0].clientY) - rect.top) + 1;
				if (height < 90) {
					height = 90;
				}
				back.style.width = width + 'px';
				back.style.height = height + 'px';
				back.setAttribute('icon-width', width + 'px');
				back.setAttribute('icon-height', height + 'px');
			} else {
				const left = (((e.x !== undefined) ? e.x : e.touches[0].clientX) - pt.x);
				const top = (((e.y !== undefined) ? e.y : e.touches[0].clientY) - pt.y);
				back.style.left = left + 'px';
				back.style.top = top + 'px';
				back.setAttribute('icon-left', left + 'px');
				back.setAttribute('icon-top', top + 'px');
			}
			_screenResize();
		};
		const backMouseEnd = function(e) {
			e.preventDefault();
			document.removeEventListener('mousemove', backTouchMove, false);
			['mouseup', 'mouseleave'].forEach(function(event) {
				document.removeEventListener(event, backMouseEnd, false);
			});
		};
		const backTouchEnd = function(e) {
			e.preventDefault();
			document.removeEventListener('touchmove', backTouchMove, false);
			['touchend', 'touchcancel'].forEach(function(event) {
				document.removeEventListener(event, backTouchEnd, false);
			});
		};
		document.body.append(back);
	} else {
		back.style.display = 'block';
		if (back.classList.contains('icon')) {
			const b_rect = back.getBoundingClientRect();
			if (b_rect.left + b_rect.width > window.innerWidth) {
				const left = window.innerWidth - b_rect.width;
				back.style.left = left + 'px';
				back.setAttribute('icon-left', left + 'px');
			}
			if (b_rect.top + b_rect.height > window.innerHeight) {
				const top = window.innerHeight - b_rect.height;
				back.style.top = top + 'px';
				back.setAttribute('icon-top', top + 'px');
			}
		}
	}
	let screen = document.getElementById('lib-screen');
	if (!screen) {
		screen = document.createElement('canvas');
		screen.setAttribute('id', 'lib-screen');
		screen.setAttribute('oncontextmenu', 'return false;');
		screen.style.zIndex = 501;
		screen.style.backgroundColor = '#fff';
		screen.style.position = 'absolute';
		screen.style.width = '100%';
		screen.style.height = '100%';
		screen.style.setProperty('--top', 'env(safe-area-inset-top)');
		screen.style.setProperty('--bottom', 'env(safe-area-inset-bottom)');
		screen.style.touchAction = 'none';
		screen.addEventListener('mousedown', _mouseDown, false);
		screen.addEventListener('mousemove', _mouseMove, false);
		screen.addEventListener('touchstart', _mouseDown, false);
		screen.addEventListener('touchmove', _mouseMove, false);
		back.append(screen);
	}
	// The app page (/app/) shows the program only: no button closes or
	// shrinks the screen, and the speaker is at the right edge.
	const appMode = _screenAppMode();
	let sound = document.getElementById('lib-screen-sound');
	if (!sound) {
		sound = document.createElement('div');
		sound.setAttribute('id', 'lib-screen-sound');
		if (ScriptExec.lib['$op'].mute) {
			sound.innerHTML = '<img src=\"' + _screenImageDir + 'sc_mute.svg\">';
		} else {
			sound.innerHTML = '<img src=\"' + _screenImageDir + 'sc_speaker.svg\">';
		}
		sound.style.zIndex = 502;
		sound.style.position = 'absolute';
		sound.style.right = appMode ? 'env(safe-area-inset-right)' : 'calc(env(safe-area-inset-right) + 100px)';
		sound.style.top = 'env(safe-area-inset-top)';
		sound.style.width = '40px';
		sound.style.opacity = '75%';
		sound.style.cursor = 'pointer';
		sound.style.userSelect = 'none';
		back.append(sound);
		sound.addEventListener('click', function(e) {
			e.preventDefault();
			if (ScriptExec.lib['$op'].mute) {
				ScriptExec.lib['$op'].mute = false;
				sound.innerHTML = '<img src=\"' + _screenImageDir + 'sc_speaker.svg\">';
			} else {
				ScriptExec.lib['$op'].mute = true;
				sound.innerHTML = '<img src=\"' + _screenImageDir + 'sc_mute.svg\">';
				_screenStopSound();
			}
			localStorage.setItem('pg0_screen', JSON.stringify(ScriptExec.lib['$op']));
		}, false);
	}
	let iconic = document.getElementById('lib-screen-iconic');
	if (!iconic && !appMode) {
		iconic = document.createElement('div');
		iconic.setAttribute('id', 'lib-screen-iconic');
		iconic.innerHTML = '<img src=\"' + _screenImageDir + 'sc_icon.svg\">';
		iconic.style.zIndex = 502;
		iconic.style.position = 'absolute';
		iconic.style.right = 'calc(env(safe-area-inset-right) + 50px)';
		iconic.style.top = 'env(safe-area-inset-top)';
		iconic.style.width = '40px';
		iconic.style.opacity = '75%';
		iconic.style.cursor = 'pointer';
		iconic.style.userSelect = 'none';
		back.append(iconic);
		iconic.addEventListener('click', function(e) {
			e.preventDefault();
			if (!back.classList.contains('icon')) {
				const rect = document.getElementById('ctrl-container').getBoundingClientRect();
				iconic.innerHTML = '<img src=\"' + _screenImageDir + 'sc_restore.svg\">';
				back.classList.add('icon');
				back.style.right = 'env(safe-area-inset-right)';
				if (rect.top > 100) {
					back.style.bottom = `${rect.height}px`;
				} else {
					back.style.bottom = 'env(safe-area-inset-bottom)';
				}
				if (back.getAttribute('icon-left') && back.getAttribute('icon-top')) {
					back.style.left = back.getAttribute('icon-left');
					back.style.top = back.getAttribute('icon-top');
				} else {
					back.style.left = 'unset';
					back.style.top = 'unset';
				}
				if (back.getAttribute('icon-width') && back.getAttribute('icon-height')) {
					back.style.width = back.getAttribute('icon-width');
					back.style.height = back.getAttribute('icon-height');
				} else {
					back.style.width = '200px';
					back.style.height = '240px';
				}
				back.style.outline = '1px solid #aaa';

				const b_rect = back.getBoundingClientRect();
				if (b_rect.left + b_rect.width > window.innerWidth) {
					const left = window.innerWidth - b_rect.width;
					back.style.left = left + 'px';
					back.setAttribute('icon-left', left + 'px');
				}
				if (b_rect.top + b_rect.height > window.innerHeight) {
					const top = window.innerHeight - b_rect.height;
					back.style.top = top + 'px';
					back.setAttribute('icon-top', top + 'px');
				}
			} else {
				_screenRestore();
			}
			_screenResize();
		}, false);
	}
	let close = document.getElementById('lib-screen-close');
	if (!close && !appMode) {
		close = document.createElement('div');
		close.setAttribute('id', 'lib-screen-close');
		close.innerHTML = '<img src=\"' + _screenImageDir + 'sc_close.svg\">';
		close.style.zIndex = 502;
		close.style.position = 'absolute';
		close.style.right = 'env(safe-area-inset-right)';
		close.style.top = 'env(safe-area-inset-top)';
		close.style.width = '40px';
		close.style.opacity = '75%';
		close.style.cursor = 'pointer';
		close.style.userSelect = 'none';
		back.append(close);
		close.addEventListener('click', function(e) {
			e.preventDefault();
			stop();
		}, false);
	}

	const w = param[0].v.num > 0 ? param[0].v.num : 1;
	const h = param[1].v.num > 0 ? param[1].v.num : 1;
	screen.style.width = `${w}px`;
	screen.style.height = `${h}px`;
	screen.setAttribute('width', `${w}px`);
	screen.setAttribute('height', `${h}px`);
	if (ScriptExec.lib['$offscreen']) {
		ScriptExec.lib['$offscreen'].remove();
	}
	ScriptExec.lib['$offscreen'] = document.createElement('canvas');
	ScriptExec.lib['$offscreen'].setAttribute('width', `${w}px`);
	ScriptExec.lib['$offscreen'].setAttribute('height', `${h}px`);
	screen.setAttribute('fit', 1);
	ScriptExec.lib['$controls'] = true;
	if (param.length >= 3 && param[2].v.type === TYPE_ARRAY) {
		const color = _screenGetArrayValue(param[2].v.array, 'color');
		if (color && color.v.type === TYPE_STRING) {
			screen.style.backgroundColor = color.v.str;
			ScriptExec.lib['$offscreen'].style.backgroundColor = color.v.str;
		}
		// Any value but 0 fits the screen to the window
		const fit = _screenGetArrayValue(param[2].v.array, 'fit');
		if (fit && (fit.v.type === TYPE_INTEGER || fit.v.type === TYPE_FLOAT)) {
			screen.setAttribute('fit', fit.v.num !== 0 ? 1 : 0);
		}
		// 0 hides the control buttons
		const controls = _screenGetArrayValue(param[2].v.array, 'controls');
		if (controls && (controls.v.type === TYPE_INTEGER || controls.v.type === TYPE_FLOAT)) {
			ScriptExec.lib['$controls'] = (controls.v.num !== 0);
		}
	}
	_screenShowControls();
	if (!ScriptExec.lib['$show']) {
		window.addEventListener('resize', _screenResizeDelay, false);
		window.addEventListener('orientationchange', _screenResizeDelay, false);
	}
	_screenResize();

	if (ScriptExec.lib['$i']) {
		clearInterval(ScriptExec.lib['$i']);
	}
	ScriptExec.lib['$i'] = setInterval(function() {
		if (!run) {
			clearInterval(ScriptExec.lib['$i']);
			ScriptExec.lib['$i'] = null;
			_screenStopSound();
			if (ScriptExec.lib['$offscreen']) {
				ScriptExec.lib['$offscreen'].remove();
				ScriptExec.lib['$offscreen'] = null;
			}
			if (ScriptExec.lib['$audio_ctx']) {
				ScriptExec.lib['$audio_ctx'].close();
				ScriptExec.lib['$audio_ctx'] = null;
			}
			document.getElementById('lib-screen-back').style.display = 'none';
			window.removeEventListener('resize', _screenResizeDelay, false);
			window.removeEventListener('orientationchange', _screenResizeDelay, false);
			document.removeEventListener('keydown', _screenKeyDown, false);
			document.removeEventListener('keyup', _screenKeyUp, false);
			window.removeEventListener('blur', _screenKeyClear, false);
			document.removeEventListener('visibilitychange', _screenKeyClear, false);
			ScriptExec.lib['$show'] = false;
		}
	}, 100);
	ScriptExec.lib['$show'] = true;
	return 0;
};

ScriptExec.lib['sleep'] = async function(ei, param, ret) {
	if (param.length === 0) {
		return -2;
	}
	let time = 0;
	switch (param[0].v.type) {
	case TYPE_ARRAY:
		const s = ScriptExec.arrayToString(param[0].v.array);
		time = parseInt(ScriptExec.stringToNumber(s));
		break;
	case TYPE_STRING:
		time = parseInt(ScriptExec.stringToNumber(param[0].v.str));
		break;
	default:
		time = parseInt(param[0].v.num);
		break;
	}
	const st = new Date().getTime();
	let en = st;
	while(en - st <= time && run) {
		await new Promise(resolve => setTimeout(resolve, 1));
		en = new Date().getTime();
	}
	return 0;
};

ScriptExec.lib['time'] = function(ei, param, ret) {
	ret.v.type = TYPE_FLOAT;
	ret.v.num = new Date().getTime();
	return 0;
};

ScriptExec.lib['timestring'] = function(ei, param, ret) {
	if (param.length === 0) {
		return -2;
	}
	let time = 0;
	switch (param[0].v.type) {
	case TYPE_ARRAY:
		const s = ScriptExec.arrayToString(param[0].v.array);
		time = parseInt(ScriptExec.stringToNumber(s));
		break;
	case TYPE_STRING:
		time = parseInt(ScriptExec.stringToNumber(param[0].v.str));
		break;
	default:
		time = parseInt(param[0].v.num);
		break;
	}
	const date = new Date(time);
	if (param.length === 1) {
		ret.v.type = TYPE_STRING;
		ret.v.str = date.toLocaleDateString() + ' ' + date.toLocaleTimeString();
		return 0;
	}
	let format = param[1].v.str;
	format = format.replace(/YYYY/g, date.getFullYear());
	format = format.replace(/MM/g, ('0' + (date.getMonth() + 1)).slice(-2));
	format = format.replace(/DD/g, ('0' + date.getDate()).slice(-2));
	format = format.replace(/hh/g, ('0' + date.getHours()).slice(-2));
	format = format.replace(/mm/g, ('0' + date.getMinutes()).slice(-2));
	format = format.replace(/ss/g, ('0' + date.getSeconds()).slice(-2));
	format = format.replace(/M/g, date.getMonth() + 1);
	format = format.replace(/D/g, date.getDate());
	format = format.replace(/h/g, date.getHours());
	format = format.replace(/m/g, date.getMinutes());
	format = format.replace(/s/g, date.getSeconds());
	ret.v.type = TYPE_STRING;
	ret.v.str = format;
	return 0;
};

function _screenGetCanvas() {
	if (ScriptExec.lib['$offscreen_flag']) {
		return ScriptExec.lib['$offscreen'];
	}
	return document.getElementById('lib-screen');
}

ScriptExec.lib['startoffscreen'] = async function(ei, param, ret) {
	ScriptExec.lib['$offscreen_flag'] = 1;

	const offScreen = ScriptExec.lib['$offscreen'];
	const ctx = offScreen.getContext('2d');
	ctx.drawImage(document.getElementById('lib-screen'), 0, 0);
	return 0;
};

ScriptExec.lib['endoffscreen'] = async function(ei, param, ret) {
	ScriptExec.lib['$offscreen_flag'] = 0;

	const screen = document.getElementById('lib-screen');
	const ctx = screen.getContext('2d');
	ctx.drawImage(ScriptExec.lib['$offscreen'], 0, 0);
	return 0;
};

ScriptExec.lib['startmask'] = async function(ei, param, ret) {
	let op = 'destination-in';
	if (param.length >= 1 && param[0].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[0].v.array, 'destination');
		if (vi && vi.v.type === TYPE_STRING && vi.v.str.toLowerCase() === 'out') {
			op = 'destination-out';
		}
	}
	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.globalCompositeOperation = op;
	return 0;
};

ScriptExec.lib['endmask'] = async function(ei, param, ret) {
	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.globalCompositeOperation = 'source-over';
	return 0;
};

ScriptExec.lib['clearrect'] = async function(ei, param, ret) {
	if (param.length < 4) {
		return -2;
	}
	const x = param[0].v.num;
	const y = param[1].v.num;
	const w = param[2].v.num;
	const h = param[3].v.num;

	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.clearRect(x, y, w, h);
	return 0;
};

ScriptExec.lib['drawline'] = async function(ei, param, ret) {
	if (param.length < 4) {
		return -2;
	}
	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.beginPath();
	ctx.moveTo(param[0].v.num, param[1].v.num);
	ctx.lineTo(param[2].v.num, param[3].v.num);
	ctx.lineWidth = 1;
	ctx.strokeStyle = '#000';
	if (param.length >= 5 && param[4].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[4].v.array, 'width');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			ctx.lineWidth = vi.v.num;
		}
		vi = _screenGetArrayValue(param[4].v.array, 'color');
		if (vi && vi.v.type === TYPE_STRING) {
			ctx.strokeStyle = vi.v.str;
		}
	}
	ctx.stroke();
	return 0;
};

ScriptExec.lib['drawrect'] = async function(ei, param, ret) {
	if (param.length < 4) {
		return -2;
	}
	const x = param[0].v.num;
	const y = param[1].v.num;
	const w = param[2].v.num;
	const h = param[3].v.num;
	let color = '#000';
	let width = 1;
	let fill = 0;
	if (param.length >= 5 && param[4].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[4].v.array, 'color');
		if (vi && vi.v.type === TYPE_STRING) {
			color = vi.v.str;
		}
		vi = _screenGetArrayValue(param[4].v.array, 'width');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			width = vi.v.num;
		}
		vi = _screenGetArrayValue(param[4].v.array, 'fill');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			fill = vi.v.num;
		}
	}
	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.beginPath();
	ctx.rect(x, y, w, h);
	if (fill) {
		ctx.fillStyle = color;
		ctx.fill();
	} else {
		ctx.lineWidth = width;
		ctx.strokeStyle = color;
		ctx.stroke();
	}
	return 0;
};

ScriptExec.lib['drawcircle'] = async function(ei, param, ret) {
	if (param.length < 3) {
		return -2;
	}
	const x = param[0].v.num;
	const y = param[1].v.num;
	const radiusX = param[2].v.num;
	let radiusY = radiusX;
	let rotation = 0;
	let startAngle = 0;
	let endAngle = 2 * Math.PI;
	let color = '#000';
	let width = 1;
	let fill = 0;
	let close = 0;
	if (param.length >= 4 && param[3].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[3].v.array, 'radius_y');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			radiusY = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'rotation');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			rotation = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'start');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			startAngle = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'end');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			endAngle = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'color');
		if (vi && vi.v.type === TYPE_STRING) {
			color = vi.v.str;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'width');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			width = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'fill');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			fill = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'close');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			close = vi.v.num;
		}
	}
	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.beginPath();
	// A negative radius draws the same circle
	ctx.ellipse(x, y, Math.abs(radiusX), Math.abs(radiusY), rotation, startAngle, endAngle);
	if (fill) {
		ctx.fillStyle = color;
		ctx.fill();
	} else {
		if (close) {
			ctx.closePath();
		}
		ctx.lineWidth = width;
		ctx.strokeStyle = color;
		ctx.stroke();
	}
	return 0;
};

ScriptExec.lib['drawpolyline'] = async function(ei, param, ret) {
	if (param.length < 1 || param[0].v.type !== TYPE_ARRAY) {
		return -2;
	}
	let color = '#000';
	let width = 1;
	let fill = 0;
	let close = 0;
	if (param.length >= 2 && param[1].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[1].v.array, 'color');
		if (vi && vi.v.type === TYPE_STRING) {
			color = vi.v.str;
		}
		vi = _screenGetArrayValue(param[1].v.array, 'width');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			width = vi.v.num;
		}
		vi = _screenGetArrayValue(param[1].v.array, 'fill');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			fill = vi.v.num;
		}
		vi = _screenGetArrayValue(param[1].v.array, 'close');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			close = vi.v.num;
		}
	}

	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.beginPath();
	let first = true;
	param[0].v.array.forEach(function(d, i) {
		if (d.v.type === TYPE_ARRAY && d.v.array.length >= 2) {
			if (first) {
				first = false;
				ctx.moveTo(d.v.array[0].v.num, d.v.array[1].v.num);
			} else {
				ctx.lineTo(d.v.array[0].v.num, d.v.array[1].v.num);
			}
		}
	});
	if (fill) {
		ctx.fillStyle = color;
		ctx.fill();
	} else {
		if (close) {
			ctx.closePath();
		}
		ctx.lineWidth = width;
		ctx.strokeStyle = color;
		ctx.stroke();
	}
	return 0;
};

ScriptExec.lib['drawfill'] = async function(ei, param, ret) {
	if (param.length < 3) {
		return -2;
	}
	const startX = parseInt(param[0].v.num);
	const startY = parseInt(param[1].v.num);
	let hex = param[2].v.str;
	if (hex[0] === '#') {
		hex = hex.slice(1);
	}
	let rr, gg, bb;
	if (hex.length === 3) {
		rr = hex[0] + hex[0];
		gg = hex[1] + hex[1];
		bb = hex[2] + hex[2];
	} else {
		rr = hex[0] + hex[1];
		gg = hex[2] + hex[3];
		bb = hex[4] + hex[5];
	}
	const fillColor = {r: parseInt(rr, 16), g: parseInt(gg, 16), b: parseInt(bb, 16), a: 255};

	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	const width = parseInt(screen.getAttribute('width'));
	const height = parseInt(screen.getAttribute('height'));
	if (startX < 0 || startX >= width || startY < 0 || startY >= height) {
		return 0;
	}

	const imageData = ctx.getImageData(0, 0, width, height);
	const data = imageData.data;
	const startPos = (startY * width + startX) * 4;
	const startColor = {
		r: data[startPos],
		g: data[startPos + 1],
		b: data[startPos + 2],
		a: data[startPos + 3]
	};
	if (startColor.r === fillColor.r &&
		startColor.g === fillColor.g &&
		startColor.b === fillColor.b &&
		startColor.a === fillColor.a) {
		return 0;
	}

	function matchStartColor(pixelPos) {
		return data[pixelPos] === startColor.r &&
			data[pixelPos + 1] === startColor.g &&
			data[pixelPos + 2] === startColor.b &&
			data[pixelPos + 3] === startColor.a;
	}
	function colorPixel(pixelPos) {
		data[pixelPos] = fillColor.r;
		data[pixelPos + 1] = fillColor.g;
		data[pixelPos + 2] = fillColor.b;
		data[pixelPos + 3] = fillColor.a;
	}

	const pixelStack = [[startX, startY]];
	while(pixelStack.length) {
		const newPos = pixelStack.pop();
		const x = newPos[0];
		let y = newPos[1];
		let pixelPos = (y * width + x) * 4;
		while(y-- >= 0 && matchStartColor(pixelPos)) {
			pixelPos -= width * 4;
		}
		pixelPos += width * 4;
		++y;
		let reachLeft = false;
		let reachRight = false;
		while(y++ < height - 1 && matchStartColor(pixelPos)) {
			colorPixel(pixelPos);
			if(x > 0) {
				if(matchStartColor(pixelPos - 4)) {
					if(!reachLeft){
						pixelStack.push([x - 1, y]);
						reachLeft = true;
					}
				} else if(reachLeft) {
					reachLeft = false;
				}
			}
			if(x < width - 1) {
				if(matchStartColor(pixelPos + 4)) {
					if(!reachRight) {
						pixelStack.push([x + 1, y]);
						reachRight = true;
					}
				} else if(reachRight) {
					reachRight = false;
				}
			}
			pixelPos += width * 4;
		}
	}
	ctx.putImageData(imageData, 0, 0);
	return 0;
};

ScriptExec.lib['drawscroll'] = async function(ei, param, ret) {
	if (param.length < 2) {
		return -2;
	}
	let dx = parseInt(param[0].v.num);
	let dy = parseInt(param[1].v.num);

	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	const width = parseInt(screen.getAttribute('width'));
	const height = parseInt(screen.getAttribute('height'));

	let imageData = ctx.getImageData(0, 0, width, height);
	ctx.clearRect(0, 0, width, height);

	dx = dx % width;
	dy = dy % height;
	ctx.putImageData(imageData, dx, dy);
	ctx.putImageData(imageData, dx - width, dy);
	ctx.putImageData(imageData, dx, dy - height);
	ctx.putImageData(imageData, dx - width, dy - height);
	if (dx !== 0) {
		ctx.putImageData(imageData, dx + (dx > 0 ? -width : width), dy);
	}
	if (dy !== 0) {
		ctx.putImageData(imageData, dx, dy + (dy > 0 ? -height : height));
	}
	if (dx !== 0 && dy !== 0) {
		ctx.putImageData(imageData, dx + (dx > 0 ? -width : width), dy + (dy > 0 ? -height : height));
	}
	return 0;
};

ScriptExec.lib['createimage'] = async function(ei, param, ret) {
	if (param.length < 4) {
		return -2;
	}
	const x = param[0].v.num;
	const y = param[1].v.num;
	const w = param[2].v.num;
	const h = param[3].v.num;
	let imageId = -1;
	if (param.length >= 5 && param[4].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[4].v.array, 'id');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			imageId = parseInt(vi.v.num);
		}
	}

	const screen = _screenGetCanvas();
	const tmpScreen = document.createElement('canvas');
	tmpScreen.setAttribute('width', `${w}px`);
	tmpScreen.setAttribute('height', `${h}px`);
	const tmpCtx = tmpScreen.getContext('2d');
	tmpCtx.drawImage(screen, x, y, w, h, 0, 0, w, h);
	const image = await loadImage(tmpScreen.toDataURL('image/png'));
	if (imageId >= 0 && imageId < ScriptExec.lib['$image'].length) {
		ScriptExec.lib['$image'][imageId] = image;
		ret.v.type = TYPE_INTEGER;
		ret.v.num = imageId;
	} else {
		const count = ScriptExec.lib['$image'].push(image);
		ret.v.type = TYPE_INTEGER;
		ret.v.num = count - 1;
	}

	function loadImage(src) {
		return new Promise((resolve, reject) => {
			const img = new Image();
			img.onload = () => resolve(img);
			img.onerror = (e) => reject(e);
			img.src = src;
		})
	}	
	return 0;
};

ScriptExec.lib['drawimage'] = async function(ei, param, ret) {
	if (param.length < 3) {
		return -2;
	}
	const index = parseInt(param[0].v.num);
	if (index < 0 || index >= ScriptExec.lib['$image'].length) {
		return 0;
	}
	const x = param[1].v.num;
	const y = param[2].v.num;
	let width = ScriptExec.lib['$image'][index].width;
	let height = ScriptExec.lib['$image'][index].height;
	let angle = null;
	let alpha = 1.0;
	if (param.length >= 4 && param[3].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[3].v.array, 'width');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			width = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'height');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			height = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'angle');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			angle = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'alpha');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			alpha = vi.v.num;
		}
	}

	// Fully transparent draws nothing; more than opaque is opaque
	if (alpha <= 0) {
		return 0;
	}
	if (alpha > 1) {
		alpha = 1;
	}
	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.globalAlpha = alpha;
	if (!angle) {
		ctx.drawImage(ScriptExec.lib['$image'][index], x, y, width, height);
	} else {
		ctx.save();
		ctx.translate(x + width / 2, y + height / 2);
		ctx.rotate(angle);
		ctx.drawImage(ScriptExec.lib['$image'][index], -width / 2, -height / 2, width, height);
		ctx.restore();
	}
	ctx.globalAlpha = 1.0;
	return 0;
}

ScriptExec.lib['drawtext'] = async function(ei, param, ret) {
	if (param.length < 3) {
		return -2;
	}
	let text = '';
	if (param[0].v.type === TYPE_ARRAY) {
		text = '{' + pg0_string.arrayToString(param[0].v.array) + '}'
	} else {
		text = ScriptExec.getValueString(param[0].v);
	}
	const x = param[1].v.num;
	const y = param[2].v.num;
	let color = '#000';
	let width = 1;
	let fill = 1;
	let fontStyle = '';
	let fontSize = 30;
	let fontFace = 'sans-serif';
	if (param.length >= 4 && param[3].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[3].v.array, 'color');
		if (vi && vi.v.type === TYPE_STRING) {
			color = vi.v.str;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'width');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			width = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'fill');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			fill = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'fontstyle');
		if (vi && vi.v.type === TYPE_STRING) {
			fontStyle = vi.v.str;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'fontsize');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			fontSize = vi.v.num;
		}
		vi = _screenGetArrayValue(param[3].v.array, 'fontface');
		if (vi && vi.v.type === TYPE_STRING) {
			fontFace = vi.v.str;
		}
	}
	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.font = `${fontStyle} ${fontSize}px ${fontFace}`;
	if (fill) {
		ctx.fillStyle = color;
		ctx.fillText(text, x, y + fontSize);
	} else {
		ctx.lineWidth = width;
		ctx.strokeStyle = color;
		ctx.strokeText(text, x, y + fontSize);
	}
	return 0;
};

ScriptExec.lib['measuretext'] = async function(ei, param, ret) {
	if (param.length < 1) {
		return -2;
	}
	let text = '';
	if (param[0].v.type === TYPE_ARRAY) {
		text = '{' + pg0_string.arrayToString(param[0].v.array) + '}'
	} else {
		text = ScriptExec.getValueString(param[0].v);
	}
	let fontStyle = '';
	let fontSize = 30;
	let fontFace = 'sans-serif';
	if (param.length >= 2 && param[1].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[1].v.array, 'fontstyle');
		if (vi && vi.v.type === TYPE_STRING) {
			fontStyle = vi.v.str;
		}
		vi = _screenGetArrayValue(param[1].v.array, 'fontsize');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			fontSize = vi.v.num;
		}
		vi = _screenGetArrayValue(param[1].v.array, 'fontface');
		if (vi && vi.v.type === TYPE_STRING) {
			fontFace = vi.v.str;
		}
	}
	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	ctx.font = `${fontStyle} ${fontSize}px ${fontFace}`;
	const mesure = ctx.measureText(text);

	const w = ScriptExec.initValueInfo();
	w.name = 'width';
	w.v.type = TYPE_INTEGER;
	w.v.num = mesure.actualBoundingBoxRight + mesure.actualBoundingBoxLeft;
	const h = ScriptExec.initValueInfo();
	h.name = 'height';
	h.v.type = TYPE_INTEGER;
	h.v.num = mesure.actualBoundingBoxAscent + mesure.actualBoundingBoxDescent;
	ret.v.array = [w, h];
	ret.v.type = TYPE_ARRAY;
	return 0;
};

ScriptExec.lib['rgbtopoint'] = async function(ei, param, ret) {
	if (param.length < 2) {
		return -2;
	}
	const x = param[0].v.num;
	const y = param[1].v.num;

	const screen = _screenGetCanvas();
	const ctx = screen.getContext('2d', {willReadFrequently: true});
	const imgData = ctx.getImageData(x, y, 1, 1);
	
	const r = ScriptExec.initValueInfo();
	r.name = 'r';
	r.v.type = TYPE_INTEGER;
	r.v.num = imgData.data[0];
	const g = ScriptExec.initValueInfo();
	g.name = 'g';
	g.v.type = TYPE_INTEGER;
	g.v.num = imgData.data[1];
	const b = ScriptExec.initValueInfo();
	b.name = 'b';
	b.v.type = TYPE_INTEGER;
	b.v.num = imgData.data[2];
	
	ret.v.array = [r, g, b];
	ret.v.type = TYPE_ARRAY;
	return 0;
};

ScriptExec.lib['rgbtohex'] = async function(ei, param, ret) {
	if (param.length === 0 || param[0].v.type !== TYPE_ARRAY || param[0].v.array.length < 3) {
		return -2;
	}
	let r = 0, g = 0, b = 0;
	if (!param[0].v.array[0].name) {
		r = param[0].v.array[0].v.num;
		g = param[0].v.array[1].v.num;
		b = param[0].v.array[2].v.num;
	} else {
		let vi = _screenGetArrayValue(param[0].v.array, 'r')
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			r = vi.v.num;
		}
		vi = _screenGetArrayValue(param[0].v.array, 'g')
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			g = vi.v.num;
		}
		vi = _screenGetArrayValue(param[0].v.array, 'b')
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			b = vi.v.num;
		}
	}
	ret.v.type = TYPE_STRING;
	ret.v.str = '#' + [r, g, b].map(function(value) {
		return ('0' + parseInt(value).toString(16)).slice(-2);
	}).join('');
	return 0;
};

ScriptExec.lib['hextorgb'] = async function(ei, param, ret) {
	if (param.length === 0 || param[0].v.type !== TYPE_STRING) {
		return -2;
	}
	let hex = param[0].v.str;
	if (hex[0] === '#') {
		hex = hex.slice(1);
	}
	let rr, gg, bb;
	if (hex.length === 3) {
		rr = hex[0] + hex[0];
		gg = hex[1] + hex[1];
		bb = hex[2] + hex[2];
	} else {
		rr = hex[0] + hex[1];
		gg = hex[2] + hex[3];
		bb = hex[4] + hex[5];
	}
	const r = ScriptExec.initValueInfo();
	r.name = 'r';
	r.v.type = TYPE_INTEGER;
	r.v.num = parseInt(rr, 16);
	if (isNaN(r.v.num)) {
		r.v.num = 0;
	}
	const g = ScriptExec.initValueInfo();
	g.name = 'g';
	g.v.type = TYPE_INTEGER;
	g.v.num = parseInt(gg, 16);
	if (isNaN(g.v.num)) {
		g.v.num = 0;
	}
	const b = ScriptExec.initValueInfo();
	b.name = 'b';
	b.v.type = TYPE_INTEGER;
	b.v.num = parseInt(bb, 16);
	if (isNaN(b.v.num)) {
		b.v.num = 0;
	}
	ret.v.array = [r, g, b];
	ret.v.type = TYPE_ARRAY;
	return 0;
};

// Touch events
ScriptExec.lib['intouch'] = async function(ei, param, ret) {
	const x = ScriptExec.initValueInfo();
	x.name = 'x';
	x.v.type = TYPE_INTEGER;
	x.v.num = ScriptExec.lib['$touch'].x;
	const y = ScriptExec.initValueInfo();
	y.name = 'y';
	y.v.type = TYPE_INTEGER;
	y.v.num = ScriptExec.lib['$touch'].y;
	const t = ScriptExec.initValueInfo();
	t.name = 'touch';
	t.v.type = TYPE_INTEGER;
	t.v.num = ScriptExec.lib['$touch'].touch;
	const b = ScriptExec.initValueInfo();
	b.name = 'button';
	b.v.type = TYPE_INTEGER;
	b.v.num = ScriptExec.lib['$touch'].button;

	const m = ScriptExec.initValueInfo();
	m.name = 'pos';
	m.v.type = TYPE_ARRAY;
	m.v.array = [];
	ScriptExec.lib['$touch'].pos.forEach(function(pos) {
		const xx = ScriptExec.initValueInfo();
		xx.name = 'x';
		xx.v.type = TYPE_INTEGER;
		xx.v.num = pos.x;
		const yy = ScriptExec.initValueInfo();
		yy.name = 'y';
		yy.v.type = TYPE_INTEGER;
		yy.v.num = pos.y;

		const mm = ScriptExec.initValueInfo();
		mm.v.type = TYPE_ARRAY;
		mm.v.array = [xx, yy];
		m.v.array.push(mm);
	});
	ret.v.array = [x, y, t, b, m];
	ret.v.type = TYPE_ARRAY;
	return 0;
};

// Key events
ScriptExec.lib['inkey'] = async function(ei, param, ret) {
	if (param.length === 0) {
		ret.v.array = [];
		ret.v.type = TYPE_ARRAY;
		ScriptExec.lib['$key'].forEach(function(key) {
			const vi = ScriptExec.initValueInfo();
			vi.v.type = TYPE_STRING;
			vi.v.str = key;
			ret.v.array.push(vi);
		});
		return 0;
	}
	if (param[0].v.type === TYPE_ARRAY) {
		const m = param[0].v.array.some(function(a) {
			const text = ScriptExec.getValueString(a.v).toLowerCase();
			const r = ScriptExec.lib['$key'].find(function(key) {
				return (key.toLowerCase() === text);
			});
			return r ? false : true;
		});
		ret.v.type = TYPE_INTEGER;
		ret.v.num = m ? 0 : 1;
	} else {
		const text = ScriptExec.getValueString(param[0].v).toLowerCase();
		const r = ScriptExec.lib['$key'].find(function(key) {
			return (key.toLowerCase() === text);
		});
		ret.v.type = TYPE_INTEGER;
		ret.v.num = r ? 1 : 0;
	}
	return 0;
};

function _screenGetArrayValue(array, key) {
	const tmp_key = key.toLowerCase();
	return array.find(function(v) {
		return v.name !== '' && tmp_key === v.name.toLowerCase();
	});
}

function _screenNoteFrequency(note) {
	const notePattern = /^([A-Ga-g][#b]?)(\d+)?$/;
	const match = note.match(notePattern);
	if (!match) {
		return 0;
	}
	const noteName = match[1];
	const octave = match[2] ? parseInt(match[2]) : 4;
	const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
	const noteIndex = notes.indexOf(noteName.toUpperCase());
	const a4Index = notes.indexOf('A');
	const semitonesFromA4 = noteIndex - a4Index + (octave - 4) * 12;
	return 440 * Math.pow(2, semitonesFromA4 / 12);
}

ScriptExec.lib['playsound'] = async function(ei, param, ret) {
	if (param.length < 3) {
		return -2;
	}
	if (_screenMuted()) {
		return 0;
	}
	let frequency = param[0].v.num;
	if (param[0].v.type === TYPE_STRING) {
		frequency = _screenNoteFrequency(param[0].v.str);
	}
	const start = param[1].v.num;
	const end = param[2].v.num;
	let volume = 1.0;
	if (param.length >= 4) {
		volume = param[3].v.num;
	}
	_screenPlaySound(frequency, start, end, volume, null);
	return 0;
};

ScriptExec.lib['playmusic'] = async function(ei, param, ret) {
	if (param.length < 1 || param[0].v.type !== TYPE_ARRAY) {
		return -2;
	}
	if (_screenMuted()) {
		return 0;
	}
	let repeat = 0;
	if (param.length >= 2 && param[1].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[1].v.array, 'repeat');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			repeat = vi.v.num;
		}
	}
	if (repeat) {
		_screenRepeatSounds(param[0].v.array);
	} else {
		_screenPlayMusic(param[0].v.array, null);
	}
	return 0;
};

ScriptExec.lib['stopsound'] = async function(ei, param, ret) {
	_screenStopSound();
	return 0;
}

// Background music track: replaces the previous bgm only, sound effects keep playing.
ScriptExec.lib['bgm'] = async function(ei, param, ret) {
	_screenStopSound('bgm');
	if (param.length === 0 || param[0].v.type !== TYPE_ARRAY || param[0].v.array.length === 0) {
		return 0;
	}
	if (_screenMuted()) {
		return 0;
	}
	let repeat = 1;
	if (param.length >= 2 && param[1].v.type === TYPE_ARRAY) {
		let vi = _screenGetArrayValue(param[1].v.array, 'repeat');
		if (vi && (vi.v.type === TYPE_INTEGER || vi.v.type === TYPE_FLOAT)) {
			repeat = vi.v.num;
		}
	}
	if (repeat) {
		_screenRepeatSounds(param[0].v.array, 'bgm');
	} else {
		_screenPlayMusic(param[0].v.array, null, 'bgm');
	}
	return 0;
};

// The browser keeps an AudioContext that was created before the first user
// gesture suspended (a program started by the app page opens the screen before any
// tap). Once the page has been interacted with, resume() is allowed anywhere.
function _screenResumeAudio() {
	const ctx = ScriptExec.lib['$audio_ctx'];
	if (ctx && ctx.state === 'suspended') {
		ctx.resume().catch(function() {});
	}
}
function _screenPlaySound(frequency, start, end, volume, callback, group) {
	if (!ScriptExec.lib['$audio_ctx']) {
		ScriptExec.lib['$audio_ctx'] = new (window.AudioContext || window.webkitAudioContext)();
	}
	const ctx = ScriptExec.lib['$audio_ctx'];
	_screenResumeAudio();
	const gainNode = ctx.createGain();
	gainNode.gain.value = volume * 0.5;
	const oscillator = ctx.createOscillator();
	oscillator.type = 'square';
	oscillator.group = group || '';
	oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);
	oscillator.connect(gainNode).connect(ctx.destination);
	oscillator.start(ctx.currentTime + (start / 1000));
	oscillator.stop(ctx.currentTime + (start / 1000) + (end / 1000));
	oscillator.onended = () => {
		const index = ScriptExec.lib['$oscillators'].indexOf(oscillator);
		if (index > -1) {
			ScriptExec.lib['$oscillators'].splice(index, 1);
		}
		if (callback && !oscillator.stopSound) {
			callback();
		}
	};
	if (!ScriptExec.lib['$oscillators']) {
		ScriptExec.lib['$oscillators'] = [];
	}
	ScriptExec.lib['$oscillators'].push(oscillator);
}
// Notes of one playMusic() or bgm() that are played (the same as the Windows version); the rest is not.
// A library is loaded again by every run, so its names are declared with var:
// a second const or let of the same name stops the whole file from loading.
var _SCREEN_NOTES_MAX = 10000;
function _screenPlayMusic(array, callback, group) {
	let start = 0;
	let baseVolume = 1.0;
	// The callback goes with the last note that is played.
	let last = -1;
	let count = 0;
	for (let i = 0; i < array.length && count < _SCREEN_NOTES_MAX; i++) {
		const v = array[i].v;
		if (v.type === TYPE_ARRAY && v.array.length >= 2) {
			last = i;
			count++;
		}
	}
	array.forEach(function(d, i) {
		if (i > last) {
			return;
		}
		if (d.v.type === TYPE_ARRAY && d.v.array.length > 0) {
			// Keys are case-insensitive like every array key
			if (d.v.array[0].name.toLowerCase() === 'start') {
				start = d.v.array[0].v.num;
				return;
			} else if (d.v.array[0].name.toLowerCase() === 'volume') {
				baseVolume = d.v.array[0].v.num;
				return;
			}
		}
		if (d.v.type === TYPE_ARRAY && d.v.array.length >= 2) {
			let frequency = d.v.array[0].v.num;
			if (d.v.array[0].v.type === TYPE_STRING) {
				frequency = _screenNoteFrequency(d.v.array[0].v.str);
			}
			const len = d.v.array[1].v.num;
			let volume = baseVolume;
			if (d.v.array.length >= 3) {
				volume = d.v.array[2].v.num;
			}
			if (i === last) {
				_screenPlaySound(frequency, start, len, volume, callback, group);
			} else {
				_screenPlaySound(frequency, start, len, volume, null, group);
			}
			start += len;
		}
	});
}
function _screenRepeatSounds(array, group) {
	_screenPlayMusic(array, function() {
		_screenRepeatSounds(array, group);
	}, group);
}
function _screenStopSound(group) {
	const remain = [];
	ScriptExec.lib['$oscillators'].forEach(function(oscillator) {
		if (group && oscillator.group !== group) {
			remain.push(oscillator);
			return;
		}
		oscillator.stopSound = 1;
		oscillator.stop();
	});
	ScriptExec.lib['$oscillators'] = remain;
}

// A key stays pressed until its keyup. The browser repeats keydown only for
// the last key pressed (and not at all when the OS turns repeating off), so a
// held key must not be dropped for want of repeats.
function _screenKeyDown(e) {
	e.preventDefault();
	_screenResumeAudio();
	const prev = e.code ? ScriptExec.lib['$keyCodes'][e.code] : undefined;
	if (prev !== undefined && prev !== e.key) {
		_screenKeyRemove(prev);
	}
	if (e.code) {
		ScriptExec.lib['$keyCodes'][e.code] = e.key;
	}
	if (!ScriptExec.lib['$key'].includes(e.key)) {
		ScriptExec.lib['$key'].push(e.key);
	}
}
function _screenKeyUp(e) {
	e.preventDefault();
	// The key a keydown recorded for this physical key: with Shift pressed or
	// released in between, the keyup names it differently ("a" and "A").
	const key = (e.code && ScriptExec.lib['$keyCodes'][e.code] !== undefined) ? ScriptExec.lib['$keyCodes'][e.code] : e.key;
	if (e.code) {
		delete ScriptExec.lib['$keyCodes'][e.code];
	}
	_screenKeyRemove(key);
	_screenKeyRemove(e.key);
	// While Command is held on a Mac, the other keys send no keyup.
	if (e.key === 'Meta') {
		_screenKeyClear();
	}
}
function _screenKeyRemove(key) {
	ScriptExec.lib['$key'] = ScriptExec.lib['$key'].filter(function(d) {
		return d !== key;
	});
}
// Keyups are not sent to a window that has lost the focus or been hidden.
function _screenKeyClear(e) {
	if (e && e.type === 'visibilitychange' && document.visibilityState !== 'hidden') {
		return;
	}
	ScriptExec.lib['$key'] = [];
	ScriptExec.lib['$keyCodes'] = {};
}

// Whether this is the app page (/app/), which shows a program as an app: the
// screen has no close or minimize button (the page shows its console when the
// program ends).
function _screenAppMode() {
	return typeof pg0_app !== 'undefined' && !!pg0_app;
}

// Shows the screen over the whole page again after it was minimized
function _screenRestore() {
	const back = document.getElementById('lib-screen-back');
	document.getElementById('lib-screen-iconic').innerHTML = '<img src=\"' + _screenImageDir + 'sc_icon.svg\">';
	back.classList.remove('icon');
	back.style.left = '0';
	back.style.right = 'unset';
	back.style.top = '0';
	back.style.bottom = 'unset';
	back.style.width = '100%';
	back.style.height = '100%';
	back.style.outline = 'unset';
}

// With the "controls" option of startScreen() set to 0 the screen has no sound
// and minimize buttons, only the close button of the editor.
function _screenShowControls() {
	const show = ScriptExec.lib['$controls'];
	['lib-screen-sound', 'lib-screen-iconic'].forEach(function(id) {
		const button = document.getElementById(id);
		if (button) {
			button.style.display = show ? 'block' : 'none';
		}
	});
	if (!show && document.getElementById('lib-screen-back').classList.contains('icon')) {
		_screenRestore();
	}
}

// The mute setting is used only while its button is shown
function _screenMuted() {
	return !!(ScriptExec.lib['$controls'] && ScriptExec.lib['$op'] && ScriptExec.lib['$op'].mute);
}

function _screenResizeDelay() {
	setTimeout(function() {
		_screenResize();
	}, 100);
}
function _screenResize() {
	const screen = document.getElementById('lib-screen');
	if (!screen) {
		return;
	}
	const width = parseInt(getComputedStyle(screen).width);
	const height = parseInt(getComputedStyle(screen).height);

	const top = parseInt(window.getComputedStyle(screen).getPropertyValue('--top'));
	const bottom = parseInt(window.getComputedStyle(screen).getPropertyValue('--bottom'));
	const back = document.getElementById('lib-screen-back');
	const rect = back.getBoundingClientRect();

	const sound = document.getElementById('lib-screen-sound');
	const iconic = document.getElementById('lib-screen-iconic');
	const close = document.getElementById('lib-screen-close');

	screen.style.left = `calc(50% - ${width}px / 2)`;
	let windowHeight;
	if (back.classList.contains('icon')) {
		screen.style.top = `calc(50% - ${height}px / 2 + 20px)`;
		windowHeight = rect.height - 40;
		sound.style.right = '100px';
		sound.style.top = '0px';
		if (iconic) {
			iconic.style.right = '50px';
			iconic.style.top = '0px';
		}
		if (close) {
			close.style.right = '0px';
			close.style.top = '0px';
		}
	} else {
		screen.style.top = `calc(50% - ${height}px / 2 + env(safe-area-inset-top) - ${(top + bottom) / 2}px)`;
		windowHeight = rect.height - top - bottom;
		// (the app page has the speaker alone, at the right edge)
		sound.style.right = _screenAppMode() ? 'env(safe-area-inset-right)' : 'calc(env(safe-area-inset-right) + 100px)';
		sound.style.top = 'env(safe-area-inset-top)';
		if (iconic) {
			iconic.style.right = 'calc(env(safe-area-inset-right) + 50px)';
			iconic.style.top = 'env(safe-area-inset-top)';
		}
		if (close) {
			close.style.right = 'env(safe-area-inset-right)';
			close.style.top = 'env(safe-area-inset-top)';
		}
	}
	// Without fit the screen is shown 1:1, except while it is minimized
	if (screen.getAttribute('fit') !== '1' && !back.classList.contains('icon')) {
		screen.style.transform = 'unset';
		ScriptExec.lib['$scale'] = 1;
		return;
	}
	ScriptExec.lib['$scale'] = rect.width / width;
	if (height * ScriptExec.lib['$scale'] > windowHeight) {
		ScriptExec.lib['$scale'] = windowHeight / height;
	}
	screen.style.transform = `scale(${ScriptExec.lib['$scale']}, ${ScriptExec.lib['$scale']})`;
}
