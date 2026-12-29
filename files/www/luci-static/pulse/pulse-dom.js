/*
 * LuCI Pulse Theme - DOM 归一化
 * 目标：让所有页面都和「状态 - 概览」一个长相。
 *  LuCI 各页结构不统一：总览是 .cbi-section 卡片里放表；路由/进程/软件包/启动项
 *  这些页的表格是裸挂在 #view（或无名 div）下的，说明文字也是裸 <p>。
 *  这里在渲染完成后把裸表格套进 .pulse-card 卡壳、把裸说明文字打上 .pulse-chip，
 *  再由 cascade.css 统一样式。
 */
(function () {
	'use strict';

	if (window.__pulseDomReady)
		return;
	window.__pulseDomReady = true;

	function bgAlpha(el) {
		var bg = getComputedStyle(el).backgroundColor || '';
		var m = bg.match(/rgba?\(([^)]+)\)/);
		if (!m)
			return 0;
		var p = m[1].split(',').map(function (v) { return parseFloat(v); });
		return (p.length > 3) ? p[3] : 1;
	}

	function hasGlassAncestor(el, stop) {
		var n = el.parentElement;
		while (n && n !== stop) {
			if (bgAlpha(n) > 0.3)
				return true;
			n = n.parentElement;
		}
		return false;
	}

	function wrapTables(ctx) {
		var list = ctx.querySelectorAll('table');
		for (var i = 0; i < list.length; i++) {
			var t = list[i];
			if (t.closest('.pulse-card') || t.closest('.cbi-section'))
				continue;
			var r = t.getBoundingClientRect();
			if (r.height < 30 || r.width < 120)
				continue;
			if (hasGlassAncestor(t, ctx))
				continue;
			var card = document.createElement('div');
			card.className = 'pulse-card';
			t.parentNode.insertBefore(card, t);
			card.appendChild(t);
		}
	}

	function markChips(ctx) {
		var list = ctx.querySelectorAll('p, .cbi-section-descr, .cbi-map-descr');
		for (var i = 0; i < list.length; i++) {
			var p = list[i];
			if (p.classList.contains('pulse-chip'))
				continue;
			if (p.closest('.pulse-card') || p.closest('.cbi-section'))
				continue;
			if (p.querySelector('table, input, select, textarea, button, .cbi-value'))
				continue;
			if (p.textContent.trim().length > 260)
				continue;
			var r = p.getBoundingClientRect();
			if (r.height < 12 || r.height > 140)
				continue;
			p.classList.add('pulse-chip');
		}
	}

	function markActions(ctx) {
		var list = ctx.querySelectorAll('.cbi-page-actions');
		for (var i = 0; i < list.length; i++)
			list[i].classList.add('pulse-actions');
	}


	function wrapEditorBlocks(ctx) {
		/* cron 这类页把 textarea 塞在一个裸 <p> 里，给它套个卡 */
		var list = ctx.querySelectorAll('p > textarea, p > pre');
		for (var i = 0; i < list.length; i++) {
			var p = list[i].parentNode;
			if (p.tagName.toLowerCase() !== 'p' || p.closest('.pulse-card'))
				continue;
			var card = document.createElement('div');
			card.className = 'pulse-card';
			p.parentNode.insertBefore(card, p);
			card.appendChild(p);
		}
	}


	function stretchTables(ctx) {
		/* 卡片里的表格撑满卡片宽度（LuCI 默认按内容收缩，会留一大块空） */
		var ts = ctx.querySelectorAll('table.table');
		for (var i = 0; i < ts.length; i++) {
			var t = ts[i], par = t.parentElement;
			if (!par || t.classList.contains('pulse-keep-width'))
				continue;
			if (!par.closest('.cbi-section, .pulse-card'))
				continue;
			if (t.offsetWidth < par.clientWidth - 12)
				t.style.setProperty('width', '100%', 'important');
			t.style.setProperty('background', 'rgba(3,17,25,.40)', 'important');
			t.style.setProperty('border', '1px solid rgba(255,255,255,.07)', 'important');
			t.style.setProperty('border-radius', '14px', 'important');
			t.style.setProperty('border-collapse', 'separate', 'important');
			t.style.setProperty('border-spacing', '0', 'important');
			t.style.setProperty('overflow', 'hidden', 'important');
		}
	}


	function stretchSections(ctx) {
		var ss = ctx.querySelectorAll('.cbi-section .cbi-section');
		for (var i = 0; i < ss.length; i++) {
			var el = ss[i], par = el.parentElement;
			if (par && el.offsetWidth < par.clientWidth - 12)
				el.style.setProperty('width', '100%', 'important');
		}
	}




	function fixResizeable(ctx) {
		/*
		 * 文件管理器（luci-app-filemanager）把表格塞在 .resizeable 里并写死
		 * width:400px / height:800px，导致表格只有 ~672px、右侧一大片空。
		 * 这里去掉定宽，让它跟着内容区走。
		 */
		var rs = ctx.querySelectorAll('.resizeable');
		for (var i = 0; i < rs.length; i++) {
			var el = rs[i];
			el.style.setProperty('width', '100%', 'important');
			el.style.setProperty('max-width', '100%', 'important');
			el.style.setProperty('min-width', '0', 'important');
			if (el.offsetHeight > 700)
				el.style.setProperty('height', 'auto', 'important');
			el.style.setProperty('min-height', '520px', 'important');
			el.style.setProperty('resize', 'none', 'important');
		}
	}

	function hasGlass(el) {
		var n = el;
		while (n && n !== document.body) {
			if (bgAlpha(n) > 0.25)
				return true;
			n = n.parentElement;
		}
		return false;
	}

	function markRichNotes(ctx) {
		/* 带小标题/列表的说明块（防火墙流量表那种）本身是一块文字，给它套玻璃板 */
		var sel = '.cbi-map-descr, .cbi-section-descr, .cbi-map h4, .cbi-section h4';
		var els = ctx.querySelectorAll(sel);
		for (var i = 0; i < els.length; i++) {
			var el = els[i];
			if (el.classList.contains('pulse-note') || el.classList.contains('pulse-chip'))
				continue;
			if (el.closest('.pulse-note'))
				continue;
			var hasList = el.querySelector('ul, ol, dl');
			var hasHead = el.querySelector('h3, h4, h5');
			var isHead = /^h[3-5]$/i.test(el.tagName);
			if (!hasList && !hasHead && !isHead)
				continue;
			/* 已经有玻璃底的容器就不再套 */
			var par = el.parentElement;
			if (par && !par.closest('.pulse-note') && hasGlass(par))
				continue;
			el.classList.add('pulse-note');
			if (isHead) {
				var sib = [], n = el.nextElementSibling;
				while (n && (n.tagName.toLowerCase() === 'ul' || n.tagName.toLowerCase() === 'ol' ||
					n.tagName.toLowerCase() === 'p' || n.tagName.toLowerCase() === 'div' && !n.classList.contains('cbi-section'))) {
					sib.push(n); n = n.nextElementSibling;
				}
				for (var j = 0; j < sib.length; j++)
					if (!sib[j].querySelector('table'))
						sib[j].classList.add('pulse-note-in');
				if (sib.length) {
					el.classList.add('pulse-note-head');
				}
			}
		}
	}

	function wrapForms(ctx) {
		/* 日志页这种裸表单（筛选控件直接压在照片上）套一层玻璃卡 */
		var fs = ctx.querySelectorAll('form');
		for (var i = 0; i < fs.length; i++) {
			var f = fs[i];
			if (f.classList.contains('pulse-form-panel'))
				continue;
			if (f.closest('.pulse-card, .cbi-section'))
				continue;
			if (!f.querySelector('select, input, textarea'))
				continue;
			f.classList.add('pulse-form-panel');
		}
	}


	function wrapControlBars(ctx) {
		/* 筛选控件（日志页那种）直接压照片：给存放控件的块套小玻璃板 */
		var v = ctx.querySelector('#view') || ctx.querySelector('#maincontent');
		if (!v) return;
		var all = v.querySelectorAll('div');
		for (var i = 0; i < all.length; i++) {
			var el = all[i];
			if (el.closest('.pulse-controls, .pulse-card, .cbi-section'))
				continue;
			if (el.querySelector('table, .cbi-section, .pulse-card'))
				continue;
			if (!el.querySelector('select, input:not([type=hidden]):not([type=checkbox]), textarea, button.cbi-button'))
				continue;
			if (hasGlass(el))
				continue;
			var r = el.getBoundingClientRect();
			if (r.height < 12 || r.height > 460)
				continue;
			el.classList.add('pulse-controls');
		}
	}

	function wrapLooseText(ctx) {
		/* 裸的小标题 + 紧跟的列表（防火墙流量表那种）包成一块玻璃板 */
		var v = ctx.querySelector('#view') || ctx.querySelector('#maincontent');
		if (!v) return;
		var heads = v.querySelectorAll('h2, h3, h4, h5');
		for (var i = 0; i < heads.length; i++) {
			var h = heads[i];
			if (h.offsetHeight < 8)
				continue;
			if (h.closest('.pulse-note, .pulse-card, .cbi-section, .cbi-title'))
				continue;
			if (hasGlass(h))
				continue;
			var wrap = document.createElement('div');
			wrap.className = 'pulse-note';
			h.parentNode.insertBefore(wrap, h);
			wrap.appendChild(h);
			var n = wrap.nextElementSibling;
			while (n) {
				var tn = n.tagName.toLowerCase();
				if (tn === 'h2' || tn === 'h3' || tn === 'h4' || tn === 'h5')
					break;
				if (tn !== 'p' && tn !== 'ul' && tn !== 'ol' && tn !== 'dl' && tn !== 'div')
					break;
				if (tn === 'div' && (n.querySelector('table, .cbi-section') || n.className))
					break;
				var nxt = n.nextElementSibling;
				wrap.appendChild(n);
				n = nxt;
			}
		}
	}


	function absorbNotes(ctx) {
		/* 说明板后面紧跟的纯文字/列表并进同一块板，避免标题和正文被拆成两块 */
		var notes = ctx.querySelectorAll('.pulse-note');
		for (var i = 0; i < notes.length; i++) {
			var n = notes[i], sib = n.nextElementSibling;
			while (sib) {
				var tn = sib.tagName.toLowerCase();
				if (sib.classList.contains('pulse-note')) {
					while (sib.firstChild) n.appendChild(sib.firstChild);
					var nx0 = sib.nextElementSibling; sib.parentNode.removeChild(sib); sib = nx0; continue;
				}
				if (tn === 'h2' || tn === 'h3' || tn === 'h4' || tn === 'h5') break;
				if (tn !== 'p' && tn !== 'ul' && tn !== 'ol' && tn !== 'dl' && tn !== 'div') break;
				if (sib.classList.contains('pulse-card') || sib.classList.contains('pulse-controls')) break;
				if (tn === 'div' && sib.querySelector('table, .cbi-section')) break;
				var nx = sib.nextElementSibling;
				n.appendChild(sib);
				sib = nx;
			}
		}
	}

	/*
	 * 底图是否存在由模板判断：header.ut 找到图就输出 --pulse-bg，
	 * 找不到就给 <html> 加 .pulse-no-bg。这里不再探测，免得 bg/ 图库
	 * 有图、根目录没有 bg.webp 时被误判成无图。
	 */

	function run() {
		var ctx = document.getElementById('maincontent');
		if (!ctx)
			return;
		try {
			wrapTables(ctx);
			wrapEditorBlocks(ctx);
			fixResizeable(ctx);
			stretchTables(ctx);
			stretchSections(ctx);
			markRichNotes(ctx);
			wrapForms(ctx);
			wrapControlBars(ctx);
			wrapLooseText(ctx);
			absorbNotes(ctx);
			markChips(ctx);
			markActions(ctx);
		}
		catch (e) { /* 宁可少改，也不要整页崩 */ }
	}

	var timer = null;
	function schedule() {
		if (timer)
			clearTimeout(timer);
		timer = setTimeout(run, 120);
	}

	if (document.readyState === 'loading')
		document.addEventListener('DOMContentLoaded', schedule);
	else
		schedule();

	/* 软件包、进程这类页面的内容是 JS 异步填进来的，渲染完再补一遍 */
	var mo = new MutationObserver(function (recs) {
		for (var i = 0; i < recs.length; i++) {
			if (recs[i].addedNodes && recs[i].addedNodes.length) {
				schedule();
				return;
			}
		}
	});
	document.addEventListener('DOMContentLoaded', function () {
		if (document.body)
			mo.observe(document.body, { childList: true, subtree: true });
	});
})();
