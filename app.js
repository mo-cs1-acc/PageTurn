//using /legacy/ fixed the error on mobile (and should work on old devices)
import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs';
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs';
const wasmUrl = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/wasm/'; //Some IMSLP sheet music needs this, apparently

let currentSpreadIndex = 0; //needed for two-page spread, this is the PAGE NUMBER.
let pdfDocGlobal = null;
let pdfDGName = null;
let resizeTimeout = null; //also necessary for the first time the resize listener is called
let pagesCache = []; //this is an awesome idea
let spreadMap = [];
let spreadStart = 0;
let wideScreen = document.documentElement.clientWidth > document.documentElement.clientHeight; //does not take zoom into account
let outputScale = 1;
let previewRenderedDoc = null;
let currentPreviewIndex = 0; //current index of 50-page preview display

let settingsPopoverVisible = false; //tracks if popover is visible
let preloadTimeout = null; //similar to resizeTimeout, actually basically just a copy
let isHalfTurned = false; //tracks current state of turn

const pdfInput = document.getElementById('pdf-upload'); //used to be querySelector, but this is consistent
const container = document.getElementById('canvas-container'); //viewport in tutorial

const infoOverlay = document.getElementById('info-overlay');
const pageRange = document.getElementById('page-range');
const darkenOverlay = document.getElementById('darken-overlay');
const pageInfo = document.getElementById('page-info');

//necessary for later reassignment of pageInfo
let nameInfo = null;
let pageNum = null;
let pageCount = null;  

const pageBackward = document.getElementById('backward-page');
const pageForward = document.getElementById('forward-page');
const noTurnArea = document.getElementById('noturn-area');

let backButtonTimeout = null;
let forButtonTimeout = null;

//bottom buttons
const previewButton = document.getElementById('preview');
const exportButton = document.getElementById('pdf-export');
const settingsButton = document.getElementById('settings');

//preview
const previewMenu = document.getElementById('preview-menu');
const closePreview = document.getElementById('close-preview');
const previewContainer = document.getElementById('preview-canvascontainer');
//preview buttons
const previewPrev = document.getElementById('prev-50');
const previewNext = document.getElementById('next-50');
const previewGo = document.getElementById('go-button');
const previewCrop = document.getElementById('crop-button');
// not using this
// const previewSelected = []; //the selected pages within preview

const popoverOverlay = document.getElementById('popover-overlay');

//Settings popover elements
const settingsPopover = document.getElementById('settings-popover');
const popoverFastMode = document.getElementById('fastmode-toggle');
const popoverPreloadAuto = document.getElementById('preload-toggle')
const popoverDpiCheck = document.getElementById('dpi-toggle');
const popoverSingleFirstPage = document.getElementById('cover-onepage-toggle');
const popoverHalfTurn = document.getElementById('halfturn-toggle');
const popoverTurnArea = document.getElementById('turnarea-button');
const popoverReset = document.getElementById('reset-button');
const popoverPreloadAll = document.getElementById('preloadall-button');

getOutputScale(); //must be called after popover declaration, but anywhere below is also fine

function getOutputScale() {
	const dpr = window.devicePixelRatio || 1;
	if (popoverFastMode.checked === true) {
		outputScale = Math.max(dpr, 1.25); //dpr if it is higher, else 1.25x
	} else {
		outputScale = Math.min(dpr * 1.5, 3); //dpr*1.5 will be between 1.5 and 4.5, but 4.5 is too much
	}
}

function buildSpreadMap() {
	if (!pdfDocGlobal) return;

	const portraitMap = pagesCache.map(function(e) {
		const vp = e.getViewport({scale: 1});
		return vp.width <= vp.height;
	})

	//creates numPages-length array
	spreadMap = Array(pdfDocGlobal.numPages);

	for (let i = 0; i < pdfDocGlobal.numPages; i++) { //settled on a 0-index, but 1-index is nearly as viable
        //Only 1 page left, or screen isn't wide, or current page isn't portrait
        if ((i===0 && popoverSingleFirstPage.checked === true) || i + 1 >= pdfDocGlobal.numPages || wideScreen === false || portraitMap[i] === false || portraitMap[i + 1] === false) {
            spreadMap[i] = 1;
        } else {
            spreadMap[i] = 2;
        }
    }
}

function renderPage(page, pageDiv, parameterScale, availableWidth, availableHeight) {
	const canvas = pageDiv.querySelector('canvas');
	const ctx = canvas.getContext('2d', {alpha: false});

  	const unscaledViewport = page.getViewport({scale: 1});

	const scaleX = availableWidth / unscaledViewport.width;
	const scaleY = availableHeight / unscaledViewport.height;
	const fitScale = Math.min(scaleX, scaleY);

	const viewport = page.getViewport({scale: fitScale});

	let trueScale = parameterScale; //otherwise parameterScale cannot be changed

	//crispy
	let targetHeight = viewport.height * trueScale; //could be parameterScale but no matter
	let targetWidth = viewport.width * trueScale;

	if (popoverDpiCheck.checked) {
		//checks for side longer than 2500px, to reduce DPI
		const maxPixels = 2500;
		if (Math.max(targetHeight, targetWidth) > maxPixels) {
			trueScale *= maxPixels / Math.max(targetHeight, targetWidth); //alters trueScale to account for lower DPI
			//resets height/width to truescale
			targetHeight = viewport.height * trueScale;
			targetWidth = viewport.width * trueScale;
		}
	}

	canvas.height = Math.floor(targetHeight);
	canvas.width = Math.floor(targetWidth);

	canvas.style.width = Math.floor(viewport.width) + 'px';
	canvas.style.height = Math.floor(viewport.height) + 'px';

	const transform = [trueScale, 0, 0, trueScale, 0, 0];

	//prevents black background even with alpha false, and AFTER the canvas resize
	ctx.fillStyle = 'rgba(255,255,255,1)';
	ctx.fillRect(0, 0, canvas.width, canvas.height);

	return page.render({canvasContext: ctx, transform: transform, viewport: viewport}).promise; //this is simpler than prev code
}

async function updateDisplay() {
	if (pdfDocGlobal === null) return;

	clearTimeout(preloadTimeout);

	pageNum.value = currentSpreadIndex+1;
	pageRange.value = currentSpreadIndex+1;

	getSpreadStart(); //gets the first page in spread
	const pagesPerSpread = spreadMap[spreadStart];
	const pages = pagesCache.slice(spreadStart, spreadStart+pagesPerSpread);
	
	//creates canvas wrapper for every page (should be one or two)
	container.innerHTML = pages
		.map (function() {return '<div class="page"><canvas></canvas></div>'})
		.join('');

	//uses these values as parameters
	const availableWidth = (document.documentElement.clientWidth-10)/pagesPerSpread;
	const availableHeight = document.documentElement.clientHeight - 10;
	
	const renderPromises = pages.map(function(page,index) {
		return renderPage(page, container.children[index], outputScale, availableWidth, availableHeight);
	});

	await Promise.all(renderPromises);

	//half a second just because preloadAuto doesn't STOP running, so better be safe than sorry
	preloadTimeout = setTimeout(preloadAuto, 500);
}

function getSpreadStart() {
	let validIndex = 0;
	while (validIndex + spreadMap[validIndex] <= currentSpreadIndex) { //searches the spreadMap
		validIndex += spreadMap[validIndex];
	}
	
	spreadStart = validIndex; //this allows currentSpreadIndex to retain its value
}

window.addEventListener('resize', function() { //timeouts are fun
	//clears prev wait
	clearTimeout(resizeTimeout);

	//waits 250 ms
	resizeTimeout = setTimeout(function () {
		wideScreen = document.documentElement.clientWidth > document.documentElement.clientHeight;
		if (wideScreen === true) {
			isHalfTurned = false;
		}

		buildSpreadMap();
		updateDisplay();
		

	}, 250);

});

pdfInput.addEventListener('change', function() {
	const file = pdfInput.files[0];
	if (!file) return;

	//checks PDF, should not be necessary after accept attribute in HTML
	if (file.type !== 'application/pdf') {
		alert('File is not a PDF.');
		pdfInput.value='';
		return;
	}

	pdfDocGlobal = null;
	container.innerHTML = '';
	previewContainer.innerHTML = '';

	isHalfTurned = false;

	nameInfo = document.getElementById('name-info');
	pdfDGName = file.name;
	nameInfo.textContent = pdfDGName;

	const reader = new FileReader();

	reader.onload = function(event) {
		//raw PDF data stored here as binary array buffer
		const arrayBuffer = event.target.result;

		//raw array to virtual document
		pdfjsLib.getDocument({data: arrayBuffer, wasmUrl}).promise.then(async function(pdfDocument) {
			pdfDocGlobal = pdfDocument;
			currentSpreadIndex = 0;
			previewButton.disabled = false;
			exportButton.disabled = false;
			pageRange.style.display = 'initial';
			pageRange.max = pdfDocGlobal.numPages;
			pageRange.value = 1;
			previewRenderedDoc = null;
			currentPreviewIndex = 0;
			pageInfo.innerHTML = 'Page <input type="text" inputmode="numeric" id="page-num" /> of <span id="page-count"></span>';
			pageNum = document.getElementById('page-num');
			pageCount = document.getElementById('page-count');  
			pageNum.style.width = String(pdfDocGlobal.numPages).length + 'ch'; //ch is pretty nice for a monospaced font
			pageCount.textContent = pdfDocGlobal.numPages;
			popoverPreloadAll.disabled = false;
			popoverPreloadAll.textContent = 'Preload all';

			//loads all PDFs to minimise delay
			const pagePromises = [];
			for (let i = 1; i <= pdfDocGlobal.numPages; i++) { //making i 1-indexed works nicely
  				pagePromises.push(pdfDocGlobal.getPage(i));
			}
			pagesCache = await Promise.all(pagePromises);
			buildSpreadMap();
			updateDisplay();
		});
	};

	reader.readAsArrayBuffer(file);

});

async function preloadAll(targetPixels) {
	if (!pdfDocGlobal) return;

	const currentDoc = pdfDocGlobal;

	//one canvas
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d', {alpha: false});

	for (let i = 0; i < pagesCache.length; i++) { //almost identical to renderPage
		if (currentDoc !== pdfDocGlobal) break; //stops loading on new doc upload

		const page = pagesCache[i]; //one at a time
		const unscaledViewport = page.getViewport({scale: 1});

		//gets the higher value of the two
		const maxDimension = Math.max(unscaledViewport.width, unscaledViewport.height);
		const scale = targetPixels/maxDimension;

		const viewport = page.getViewport({scale: scale});

		canvas.width = Math.max(1, Math.floor(viewport.width));
		canvas.height = Math.max(1, Math.floor(viewport.height));

		// Sequential await just in case
		await page.render({canvasContext: ctx, viewport: viewport}).promise;

	}

	//clears canvas
	canvas.width = 0;
	canvas.height = 0;

}

async function preloadAuto() {
	if (!pdfDocGlobal || !popoverPreloadAuto.checked) return;

	const currentDoc = pdfDocGlobal;
	const currentSpread = spreadStart;
	const preloadPages = [];

	if(canGoNextSpread()) {
		const nextStart = spreadStart + spreadMap[spreadStart];
		for (let i = 0; i < spreadMap[nextStart]; i++) {
			preloadPages.push(nextStart + i);
		}
	}

	if (spreadStart > 0) {
		let prevIndex = 0;
		while (prevIndex + spreadMap[prevIndex] < spreadStart) {
			prevIndex += spreadMap[prevIndex];
		}
		for (let i = 0; i < spreadMap[prevIndex]; i++) {
			preloadPages.push(prevIndex + i);
		}
	}

	//probably should be a function
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d', {alpha: false});

	for (let i = 0; i < preloadPages.length; i++) {
		if (currentDoc !== pdfDocGlobal || currentSpread !== spreadStart) break;

		const page = pagesCache[preloadPages[i]];
		const unscaledViewport = page.getViewport({ scale: 1 });
		const maxDimension = Math.max(unscaledViewport.width, unscaledViewport.height);
		
		const scale = 1 / maxDimension;
		const viewport = page.getViewport({scale: scale});

		canvas.width = Math.max(1, Math.floor(viewport.width));
		canvas.height = Math.max(1, Math.floor(viewport.height));

		await page.render({canvasContext: ctx, viewport: viewport}).promise;
	}

	// Clean up memory
	canvas.width = 0;
	canvas.height = 0;

}


function nextSpread() { //simple enough, no checks necessary here
	getSpreadStart();
	currentSpreadIndex = spreadStart + spreadMap[spreadStart];
	updateDisplay();
}

function canGoNextSpread() { //made this a whole function
	getSpreadStart();
	return spreadStart+spreadMap[spreadStart]<pdfDocGlobal.numPages; //Cannot be equal to due to 1-index
}

function prevSpread() { //similar but different logic to getSpreadStart
	let prevIndex = 0;
	while (prevIndex + spreadMap[prevIndex] < spreadStart) { //not equals to because going backwards
		prevIndex += spreadMap[prevIndex];
	}
	currentSpreadIndex = prevIndex;
	updateDisplay(); //one run of the function at the end
}

document.addEventListener('keyup',  function(e) {
	if (pdfDocGlobal !== null && document.activeElement !== pageNum) {
		if (canGoNextSpread() && (e.code === 'Space' || e.code === 'ArrowRight' || e.code === 'ArrowDown' || e.code === 'PageDown')) {
			nextSpread();
		} else if (currentSpreadIndex > 0 && (e.code === 'ArrowLeft' || e.code === 'ArrowUp' || e.code === 'PageUp')) {
			prevSpread();
		}
	}
});

darkenOverlay.addEventListener('click', function() {
	if (!pdfDocGlobal) {
		pdfInput.click(); //reusing this idea
		return;
	}
	darkenOverlay.blur();
	infoOverlay.style.pointerEvents = 'none';
	infoOverlay.style.transition = 'opacity 200ms'; //for some reason this looks natural...
	infoOverlay.style.opacity = '0';

});

noTurnArea.addEventListener('click', function() {
	noTurnArea.blur();
	infoOverlay.style.pointerEvents = 'auto';
	infoOverlay.style.transition = 'opacity 400ms'; //...with this
	infoOverlay.style.opacity = '1';

});

pageBackward.addEventListener('click', function() {
	pageBackward.blur();
	if (pdfDocGlobal !== null && currentSpreadIndex > 0) {
		clearTimeout(backButtonTimeout);
		pageBackward.style.opacity = '1';
		prevSpread();
		backButtonTimeout = setTimeout(function() {
			pageBackward.style.opacity = '0';
		}, 400);
	}
});

pageForward.addEventListener('click', function() {
	pageForward.blur();
	if (pdfDocGlobal !== null) {
		if (canGoNextSpread()) {
			clearTimeout(forButtonTimeout);
			pageForward.style.opacity = '1';
			nextSpread();
			forButtonTimeout = setTimeout(function() {
				pageForward.style.opacity = '0';
			}, 400);
		}
	}
});

//this took a while
function pageRangeListener(e) {
	e.target.blur();
	//no input if fastmode, and no change if notfastmode (is the latter necessary?)
	if ((e.type === 'input' && popoverFastMode.checked === true) || (e.type === 'change' && popoverFastMode.checked === false)) return;
	currentSpreadIndex = parseInt(pageRange.value, 10) - 1;
	updateDisplay();

}

//the event listener only KEEPS its type of event, so both are necessary
pageRange.addEventListener('input', pageRangeListener);
pageRange.addEventListener('change', pageRangeListener);

pageInfo.addEventListener('change', function(e) {
	e.target.blur();

	isHalfTurned = false;

	let pageInput = parseInt(e.target.value, 10); //just in case

	if (isNaN(pageInput) || pageInput < 1) {
		pageInput = 1;
	} else if (pageInput > pdfDocGlobal.numPages) {
		pageInput = pdfDocGlobal.numPages;
	}

	currentSpreadIndex = pageInput - 1; //again, 0-based
	//no need to snap the page number to a valid index anymore

	updateDisplay();

});

async function populatePreview() {
	const currentDoc = pdfDocGlobal;
	previewRenderedDoc = pdfDocGlobal;
	const startIndex = currentPreviewIndex*50
	const pages = pagesCache.slice(startIndex, startIndex + 50);

	previewContainer.innerHTML = pages
		.map(function(_, index) { //apparently the underscore makes the editor understand it's not used
			const docIndex = startIndex + index;
			//backticks are fun
			return `<button type="button" class="preview-page" id="${docIndex}">
						<canvas></canvas>
						<br>
						<span class="preview-pagenum">Page ${docIndex + 1}</span>
					</button>`;
		})
		.join('');

	//Sequential render
	for (let i = 0; i < pages.length; i++) {
		if (currentDoc !== pdfDocGlobal) { //break from for loop on new upload
			previewRenderedDoc = null;
			break;
		}
		if (startIndex !== currentPreviewIndex*50) { //break on index change
			break;
		}
		await renderPage(pages[i], previewContainer.children[i], 1.25, 140, 140);
	}

}

function selectPreviewPage(pageId) {
	const selectedPage = document.getElementById(pageId);
	const prevSelect = document.querySelector('.preview-selected'); //finally reusing this after the viewport thing
	if (prevSelect) { //only runs if prevSelect is not null
		prevSelect.classList.remove('preview-selected');
	}

	selectedPage.classList.add('preview-selected');
}

previewButton.addEventListener('click', function() {
	if (!pdfDocGlobal) return;
	previewMenu.style.display = 'flex';

	const previewIndex = Math.floor(currentSpreadIndex/50); //gets appropriate index as integer

	//populate the preview-canvascontainer
	if (previewRenderedDoc !== pdfDocGlobal || currentPreviewIndex !== previewIndex) {
		currentPreviewIndex = previewIndex;
		
		//uses same check as the buttons
		if (currentPreviewIndex === 0) {
			previewPrev.disabled = true;
		} else {
			previewPrev.disabled = false;
		}
		if ((currentPreviewIndex+1) * 50 >= pdfDocGlobal.numPages) {
			previewNext.disabled = true;
		} else {
			previewNext.disabled = false;
		}

		populatePreview();
	}
	selectPreviewPage(currentSpreadIndex);
	document.getElementById(currentSpreadIndex).scrollIntoView(); //see selected, current page
});

closePreview.addEventListener('click', function() {
	previewMenu.style.display = 'none';

})

previewContainer.addEventListener('click', function(e) {
	const clickedPage = e.target.closest('.preview-page')
	if (!clickedPage) return; //apparently closest isn't actually the closest it's just going up DOM
	
	selectPreviewPage(clickedPage.id);

});

previewPrev.addEventListener('click', function() {
	currentPreviewIndex -= 1;
	previewNext.disabled = false;
	if (currentPreviewIndex === 0) { //disables if last previewIndex
		previewPrev.disabled = true;
	}
	populatePreview();
	selectPreviewPage(currentPreviewIndex*50);
	previewContainer.scrollTo(0,0); //scrolls to top, and less complicated
});

previewNext.addEventListener('click', function() {
	currentPreviewIndex += 1;
	previewPrev.disabled = false;
	if ((currentPreviewIndex+1) * 50 >= pdfDocGlobal.numPages) { //disables if last page is within current index
		previewNext.disabled = true;
	}
	populatePreview();
	selectPreviewPage(currentPreviewIndex*50);
	previewContainer.scrollTo(0,0);
});

previewGo.addEventListener('click', function() {
	previewGo.blur();
	const currentSelect = document.querySelector('.preview-selected');
	
	//actually goes to the page now
	closePreview.click();
	currentSpreadIndex = parseInt(currentSelect.id, 10); //the id is a string
	updateDisplay();

});

exportButton.addEventListener('click', async function() { //downloads for user, thank you tutorial!
	exportButton.blur();
	if (!pdfDocGlobal) return;
	const exportData = await pdfDocGlobal.saveDocument();
	const exportBlob = new Blob([exportData], {type: 'application/pdf'});

	//creates temp element to trigger download
	const exportUrl = URL.createObjectURL(exportBlob);
	const exportHyperlink = document.createElement('a');
	exportHyperlink.href = exportUrl;
	exportHyperlink.download = pdfDGName;
	exportHyperlink.style.display = 'none';
	document.body.appendChild(exportHyperlink);

	exportHyperlink.click();

	//deletes temp element and exportUrl to free space
	URL.revokeObjectURL(exportUrl);
	exportHyperlink.remove();
});

popoverOverlay.addEventListener('click', function() {
	popoverOverlay.blur(); //otherwise the settings opens and closes VERY weirdly
	settingsButton.click();
});

settingsButton.addEventListener('click', function() {
	settingsButton.blur();
	if (settingsPopoverVisible === false) {
		popoverOverlay.style.pointerEvents = 'auto';
		settingsPopover.style.pointerEvents = 'auto';
		settingsPopover.style.transition = 'opacity 400ms'; //...with this
		settingsPopover.style.opacity = '1';
		settingsPopoverVisible = true;
	} else {
		popoverOverlay.style.pointerEvents = 'none';
		settingsPopover.style.pointerEvents = 'none';
		settingsPopover.style.transition = 'opacity 200ms';
		settingsPopover.style.opacity = '0';
		settingsPopoverVisible = false;
	}

});

popoverFastMode.addEventListener('change', function() {
	if (popoverFastMode.checked === true) {
		popoverPreloadAuto.checked = true;
		popoverDpiCheck.checked = true;
	}

	getOutputScale();
	updateDisplay();

});

popoverPreloadAuto.addEventListener('change', function() {
	preloadAuto();
});

popoverDpiCheck.addEventListener('change', function() {
	updateDisplay();
});

popoverSingleFirstPage.addEventListener('change', function() { //only applicable to widescreen devices
	buildSpreadMap();
	updateDisplay();

});

//I haven't made this do anything yet because the logic is too headachey
popoverHalfTurn.addEventListener('change', function() {
	if (popoverHalfTurn.checked === false) { //turns off current half turn if it is half turned
		isHalfTurned = false;
	}

});

popoverTurnArea.addEventListener('click', function() {
	/* Ideas...
	popoverTurnArea.blur();
	settingsButton.click();

	function outOfSight(erasedElement) { //there was definitely a much easier way of doing this
		erasedElement.style.pointerEvents = 'none';
		erasedElement.style.transtion = 'opacity 0ms';
		erasedElement.style.opacity = '0';
	}
	
	//whatever, this keeps the PDF loaded
	outOfSight(infoOverlay);
	outOfSight(pageBackward);
	outOfSight(noTurnArea);
	outOfSight(pageForward);
	*/

});

popoverReset.addEventListener('click', function() {
	popoverFastMode.checked = false;
	popoverPreloadAuto.checked = true;
	popoverDpiCheck.checked = true;
	popoverSingleFirstPage.checked = false;
	popoverHalfTurn.checked = false;

	getOutputScale();

	isHalfTurned = false;

	buildSpreadMap();
	updateDisplay();

});

popoverPreloadAll.addEventListener('click', async function() {
	const preloadConfirm = confirm('Only recommended for short PDFs. Continue?');
	if (preloadConfirm===false) return;
	popoverPreloadAll.disabled = true;
	await preloadAll(1);
	popoverPreloadAll.textContent = 'Preloaded successfully!'
	popoverFastMode.checked = false;
	popoverPreloadAuto.checked = false;

});