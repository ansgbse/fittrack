/* FitTrack 5.2 equipment catalog. Metadata stays in the diary; photos use the existing v5 IndexedDB. */
(() => {
  'use strict';
  const CATEGORIES = ['Силовые тренажёры','Блочные тренажёры','Свободные веса','Беговые дорожки','Велотренажёры','Эллиптические тренажёры','Гребные тренажёры','Другие'];
  const CATEGORY_METRIC = new Map([
    ['Беговые дорожки','treadmill'],['Велотренажёры','bike'],
    ['Эллиптические тренажёры','elliptical'],['Гребные тренажёры','rower']
  ]);
  const METRIC_NAMES = {
    strength:'Вес и повторения',bodyweight:'Собственный вес',treadmill:'Беговая дорожка',bike:'Велотренажёр',
    elliptical:'Эллипс',rower:'Гребля',cardio:'Кардио'
  };
  const DB = 'fittrack-photos-v5';
  const STORE = 'photos';
  const MAX_PHOTOS = 12;
  const MAX_INPUT_BYTES = 25 * 1024 * 1024;
  const MAX_IMAGE_EDGE = 1440;
  let controller;

  const unique = value => Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && id))] : [];
  const cleanSearch = value => String(value || '').trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
  const measureToMetric = value => value === 'cardio' ? 'cardio' : value === 'reps-duration' ? 'bodyweight' : 'strength';
  const metricToMeasure = value => value === 'strength' ? 'weight-reps' : value === 'bodyweight' ? 'reps-duration' : 'cardio';
  const makeId = () => window.crypto?.randomUUID?.() || `equipment-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  function asRecord(item) {
    if (!item || typeof item !== 'object' || !item.name || !item.id) return null;
    const category = CATEGORIES.includes(item.category) ? item.category : 'Другие';
    const muscleGroups = Array.isArray(item.muscleGroups) ? item.muscleGroups.filter(value => typeof value === 'string') : typeof item.muscle === 'string' ? item.muscle.split(',').map(value => value.trim()).filter(Boolean) : [];
    const metric = CATEGORY_METRIC.get(category) || (Object.prototype.hasOwnProperty.call(METRIC_NAMES, item.metric) ? item.metric : measureToMetric(item.measureType));
    const measureType = metricToMeasure(metric);
    return {
      ...item, category, muscleGroups, muscle: muscleGroups.join(', '), metric, measureType,
      photoIds: unique(item.photoIds), favorite: Boolean(item.favorite),
      description: typeof item.description === 'string' ? item.description : '',
      notes: typeof item.notes === 'string' ? item.notes : '',
      createdAt: Number(item.createdAt) || 0
    };
  }

  function list() {
    return (controller?.getItems() || []).map(asRecord).filter(Boolean);
  }

  function filterItems(items, { search='', category='', favorites=false } = {}) {
    const query = cleanSearch(search);
    return items.filter(item => (!favorites || item.favorite) && (!category || category === item.category)
      && (!query || cleanSearch(`${item.name} ${item.category} ${item.muscle} ${item.description}`).includes(query)))
      .sort((a,b) => Number(b.favorite)-Number(a.favorite) || b.createdAt-a.createdAt || a.name.localeCompare(b.name, 'ru'));
  }

  async function storage(operation, mode = 'readonly') {
    const db = await new Promise((resolve,reject) => {
      if (!window.indexedDB) { reject(new Error('В этом режиме нельзя сохранять фото.')); return; }
      const request = window.indexedDB.open(DB, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, {keyPath:'id'});
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Не удалось открыть хранилище фото.'));
    });
    try {
      return await new Promise((resolve,reject) => {
        const tx = db.transaction(STORE, mode);
        let request;
        tx.oncomplete = () => resolve(request?.result);
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('Не удалось сохранить или прочитать фото.'));
        try { request = operation(tx.objectStore(STORE)); }
        catch (error) { tx.abort(); reject(error); }
      });
    } finally { db.close(); }
  }

  async function photo(id) {
    if (!id) return null;
    const entry = await storage(store => store.get(id));
    return entry?.blob || null;
  }

  async function writePhotos(blobs) {
    if (!blobs.size) return;
    await storage(store => {
      for (const [id,blob] of blobs) store.put({ id,blob,createdAt:Date.now() });
    }, 'readwrite');
  }

  async function decodeImage(file) {
    if (typeof window.createImageBitmap === 'function') {
      try { return await window.createImageBitmap(file); } catch { /* Safari can decode via an img instead. */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((resolve,reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Не удалось открыть фото. Попробуй JPEG или PNG.'));
        img.src = url;
      });
      return img;
    } finally { URL.revokeObjectURL(url); }
  }

  async function compressed(file) {
    if (!file || file.size <= 0 || file.size > MAX_INPUT_BYTES) throw new Error('Максимальный размер одного фото — 25 МБ.');
    if (file.type && (!/^image\//i.test(file.type) || file.type.toLowerCase() === 'image/svg+xml')) throw new Error('Выбери фотографию.');
    const image = await decodeImage(file);
    try {
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!(width > 0 && height > 0)) throw new Error('Не удалось прочитать размеры фото.');
      const factor = Math.min(1, MAX_IMAGE_EDGE / Math.max(width,height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width*factor));
      canvas.height = Math.max(1, Math.round(height*factor));
      const ctx = canvas.getContext('2d', {alpha:false});
      if (!ctx) throw new Error('Сжатие фото недоступно.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      return await new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Не удалось сжать фото.')), 'image/jpeg', 0.78));
    } finally { if (typeof image.close === 'function') image.close(); }
  }

  const imageReleases = new WeakMap();
  const imageTokens = new WeakMap();
  function setImage(img, blob, preserveUrl = false) {
    imageReleases.get(img)?.();
    if (!blob) {
      img.removeAttribute('src');
      return;
    }
    const url = URL.createObjectURL(blob);
    const release = () => {
      URL.revokeObjectURL(url);
      img.removeEventListener('load', release);
      img.removeEventListener('error', release);
      if (imageReleases.get(img) === release) imageReleases.delete(img);
    };
    imageReleases.set(img, release);
    if (!preserveUrl) {
      img.addEventListener('load', release, {once:true});
      img.addEventListener('error', release, {once:true});
    }
    img.src = url;
  }

  async function thumbnail(id,img) {
    if (!img) return false;
    const record = typeof id === 'object' && id ? id : list().find(item => item.id === id);
    const ids = unique(record?.photoIds);
    const token = {};
    imageTokens.set(img, token);
    let blob;
    try {
      for (const photoId of ids) {
        blob = await photo(photoId);
        if (blob) break;
      }
    } catch { return false; }
    if (!blob || imageTokens.get(img) !== token) return false;
    setImage(img, blob);
    return true;
  }

  function node(tag, className='', text='') {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function button(text, className, action) {
    const element = node('button',className,text);
    element.type = 'button';
    element.addEventListener('click', action);
    return element;
  }

  function mount(container, {getItems,setItems,onUse,onError} = {}) {
    if (controller) {
      if (controller.container !== container) throw new Error('Каталог тренажёров уже подключён.');
      controller.render();
      return controller.public;
    }
    if (!container || typeof getItems !== 'function' || typeof setItems !== 'function') throw new Error('Не удалось подключить каталог тренажёров.');
    const catalog = container.querySelector('#equipment-list') || container;
    const search = container.querySelector('#equipment-search');
    const categoryFilter = container.querySelector('#equipment-category-filter');
    const editor = document.querySelector('#equipment-dialog');
    const editorTitle = document.querySelector('#equipment-dialog-title');
    const form = editor.querySelector('form');
    const photoList = form.querySelector('#equipment-photo-list');
    const galleryInput = form.querySelector('#equipment-photo-input');
    const galleryAdd = form.querySelector('#equipment-photo-add');
    const viewer = document.querySelector('#equipment-photo-dialog');
    const viewerImage = viewer.querySelector('img');
    let draft, busy = false, collection = null, viewerRequest = 0;
    const editorError = node('p','equipment-editor-error');
    editorError.setAttribute('role','alert');
    editorError.hidden = true;
    photoList.after(editorError);
    const error = value => {
      const message = value?.message || String(value || 'Не удалось сохранить изменения.');
      if (editor.open) { editorError.hidden = false; editorError.textContent = message; }
      if (onError) onError(message);
      else if (!editor.open) window.alert(message);
    };
    const clearError = () => { editorError.hidden = true; editorError.textContent = ''; };
    const closeEditor = () => { if (!busy && editor.open) editor.close(); };
    const closeViewer = () => { if (viewer.open) viewer.close(); };
    editor.setAttribute('aria-labelledby', editorTitle.id);
    viewer.setAttribute('aria-label', 'Фотографии тренажёра');
    editor.querySelector('.dialog-close')?.addEventListener('click', closeEditor);
    viewer.querySelector('.dialog-close')?.addEventListener('click', closeViewer);
    editor.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    editor.addEventListener('close', () => { if (!editor.open) draft = null; });
    viewer.addEventListener('close', () => { if (!viewer.open) { viewerRequest++; collection = null; setImage(viewerImage, null); } });

    const cameraInput = node('input');
    cameraInput.type = 'file';
    cameraInput.accept = 'image/*';
    cameraInput.setAttribute('capture', 'environment');
    cameraInput.hidden = true;
    galleryInput.removeAttribute('capture');
    galleryInput.multiple = true;
    galleryAdd.textContent = 'Галерея';
    const cameraAdd = button('Камера', 'button button-outline', () => cameraInput.click());
    const sourceActions = node('div', 'equipment-source-actions');
    galleryAdd.before(sourceActions);
    sourceActions.append(galleryAdd, cameraAdd, cameraInput);
    galleryAdd.addEventListener('click', () => galleryInput.click());
    const photoHelp = node('p', 'muted equipment-photo-help', `До ${MAX_PHOTOS} фотографий; сохраняются только на устройстве.`);
    sourceActions.after(photoHelp);

    const previous = button('←', 'button button-outline', () => moveViewer(-1));
    previous.setAttribute('aria-label', 'Предыдущее фото');
    const next = button('→', 'button button-outline', () => moveViewer(1));
    next.setAttribute('aria-label', 'Следующее фото');
    const position = node('output', 'equipment-photo-index');
    const viewerControls = node('div', 'equipment-viewer-controls');
    viewerControls.append(previous,position,next);
    viewer.append(viewerControls);

    const fav = button('☆ Только избранные', 'button button-outline equipment-filter-favorites', () => {
      const active = fav.getAttribute('aria-pressed') !== 'true';
      fav.setAttribute('aria-pressed', String(active)); render();
    });
    fav.setAttribute('aria-pressed', 'false');
    container.querySelector('.equipment-toolbar')?.append(fav);
    search?.addEventListener('input', render);
    categoryFilter?.addEventListener('change', render);
    container.querySelector('#add-equipment')?.addEventListener('click', () => openEditor());

    function commit(items, redraw = true) {
      if (setItems(items) === false) throw new Error('Тренажёр не сохранился. Проверь свободное место и повтори.');
      if (redraw) render();
    }

    function render() {
      const items = filterItems(list(), {search:search?.value,category:categoryFilter?.value,favorites:fav.getAttribute('aria-pressed') === 'true'});
      const fragment = document.createDocumentFragment();
      if (!items.length) fragment.append(node('p','empty-state', list().length ? 'Ничего не найдено. Измени фильтры или поиск.' : 'Тренажёров пока нет. Добавь свой первый тренажёр.'));
      for (const item of items) {
        const card = node('article','equipment-card');
        const image = node('img','equipment-thumbnail');
        image.alt = '';
        image.decoding = 'async';
        const glyph = node('span','equipment-placeholder', CATEGORY_METRIC.has(item.category) ? '◷' : '◇');
        glyph.setAttribute('aria-hidden','true');
        const cover = button('', 'equipment-photo', () => openViewer(item.photoIds, 0, item.name));
        cover.classList.add('empty');
        cover.setAttribute('aria-label', `Открыть фотографии тренажёра «${item.name}»`);
        if (!item.photoIds.length) cover.disabled = true;
        cover.append(glyph,image);
        image.hidden = true;
        thumbnail(item,image).then(loaded => {
          if (!loaded || !cover.isConnected) return;
          image.hidden = false; glyph.hidden = true; cover.classList.remove('empty');
        });

        const body = node('div','equipment-card-body');
        const heading = node('div','equipment-card-heading');
        const favorite = button(item.favorite ? '★' : '☆','button button-outline equipment-star',() => {
          try {
            commit(getItems().map(value => value.id === item.id ? {...value,favorite:!item.favorite} : value));
            catalog.querySelectorAll('.equipment-star')[Array.from(catalog.querySelectorAll('.equipment-card')).findIndex(card => card.dataset.id === item.id)]?.focus();
          } catch (reason) { error(reason); }
        });
        favorite.setAttribute('aria-pressed', String(item.favorite));
        favorite.setAttribute('aria-label', `Избранное: ${item.name}`);
        heading.append(node('h3','',item.name),favorite);
        body.append(heading,node('p','equipment-category',item.category),
          node('p','equipment-metric',METRIC_NAMES[item.metric]));
        if (item.muscle) body.append(node('p','muted equipment-muscles',item.muscle));
        if (item.description) body.append(node('p','equipment-description',item.description));
        if (item.notes) body.append(node('p','muted equipment-notes',item.notes));

        const actions = node('div','equipment-actions');
        if (onUse) actions.append(button('В тренировку','button button-primary equipment-use',() => onUse(item)));
        actions.append(button('Редактировать','button button-outline',() => openEditor(item.id)),
          button('Удалить','button button-outline equipment-delete', () => {
            if (!window.confirm(`Удалить «${item.name}» из каталога? Сохранённые тренировки не изменятся.`)) return;
            try { commit(getItems().filter(value => value.id !== item.id)); } catch (reason) { error(reason); }
          }));
        body.append(actions);
        card.dataset.id = item.id;
        card.append(cover,body);
        fragment.append(card);
      }
      catalog.replaceChildren(fragment);
    }

    function openEditor(id = '') {
      if (editor.open) return;
      const item = list().find(value => value.id === id);
      form.reset();
      clearError();
      form.elements.namedItem('id').value = item?.id || '';
      form.elements.namedItem('name').value = item?.name || '';
      form.elements.namedItem('category').value = item?.category || CATEGORIES[0];
      form.elements.namedItem('measureType').value = item?.measureType || 'weight-reps';
      form.elements.namedItem('muscles').value = item?.muscle || '';
      form.elements.namedItem('description').value = item?.description || '';
      form.elements.namedItem('notes').value = item?.notes || '';
      editorTitle.textContent = item ? 'Редактировать тренажёр' : 'Новый тренажёр';
      draft = { id:item?.id || makeId(), photoIds:[...(item?.photoIds || [])], staged:new Map() };
      applyMeasures();
      paintEditorPhotos();
      editor.showModal();
    }

    function applyMeasures() {
      const fixed = CATEGORY_METRIC.has(form.elements.namedItem('category').value);
      const selector = form.elements.namedItem('measureType');
      if (fixed) selector.value = 'cardio';
      selector.disabled = fixed || busy;
    }

    function setBusy(value) {
      busy = value;
      form.querySelectorAll('button').forEach(item => { item.disabled = value; });
      form.setAttribute('aria-busy', String(value));
      applyMeasures();
    }

    function paintEditorPhotos() {
      const current = draft;
      const fragment = document.createDocumentFragment();
      current.photoIds.forEach((id,index) => {
        const tile = node('div','equipment-photo-thumb');
        const image = node('img');
        image.alt = '';
        const view = button('', 'equipment-photo-preview', () => openViewer(current.photoIds, index, 'Фото тренажёра', current.staged));
        view.setAttribute('aria-label', `Открыть фото ${index+1}`);
        view.append(image);
        const controls = node('div','equipment-image-actions');
        const replacement = node('input');
        replacement.type = 'file'; replacement.accept = 'image/*'; replacement.hidden = true;
        replacement.addEventListener('change', () => readInput(replacement, id));
        const replace = button('Заменить','button button-outline', () => replacement.click());
        const remove = button('Убрать','button button-outline', () => {
          if (busy) return;
          current.photoIds = current.photoIds.filter(value => value !== id);
          current.staged.delete(id);
          paintEditorPhotos();
        });
        controls.append(replace,remove,replacement);
        tile.append(view,controls);
        fragment.append(tile);
        Promise.resolve(current.staged.get(id) || photo(id)).then(blob => {
          if (draft !== current || !view.isConnected) return;
          if (blob) setImage(image,blob);
          else { image.remove(); view.textContent = 'Фото недоступно'; view.disabled = true; }
        }).catch(() => {
          if (draft === current && view.isConnected) {
            view.textContent = 'Фото недоступно'; view.disabled = true;
          }
        });
      });
      photoList.replaceChildren(fragment);
    }

    async function readInput(input, replacementId) {
      const files = Array.from(input.files || []);
      input.value = '';
      if (!files.length || busy || !draft) return;
      clearError();
      const available = replacementId ? 1 : Math.max(0,MAX_PHOTOS-draft.photoIds.length);
      const current = draft;
      if (!available) { error(`Можно сохранить до ${MAX_PHOTOS} фотографий на тренажёр.`); return; }
      if (available < files.length) error(`Выбраны первые ${available} фото, чтобы не превысить лимит.`);
      setBusy(true);
      try {
        for (const file of files.slice(0,available)) {
          try {
            const blob = await compressed(file);
            const nextId = makeId();
            current.staged.set(nextId,blob);
            if (replacementId) {
              current.staged.delete(replacementId);
              current.photoIds = current.photoIds.map(id => id === replacementId ? nextId : id);
            } else current.photoIds.push(nextId);
          } catch (reason) { error(reason); }
        }
      } finally {
        setBusy(false);
        if (draft === current && editor.open) paintEditorPhotos();
      }
    }

    galleryInput.addEventListener('change', () => readInput(galleryInput));
    cameraInput.addEventListener('change', () => readInput(cameraInput));
    form.elements.namedItem('category').addEventListener('change', applyMeasures);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!draft || busy) return;
      clearError();
      const name = form.elements.namedItem('name').value.trim();
      if (!name) { error('Введи название тренажёра.'); return; }
      const current = draft;
      const items = getItems();
      const previousItem = items.find(value => value.id === current.id);
      const category = form.elements.namedItem('category').value;
      const item = {
        ...(previousItem || {}), id:current.id, name, category,
        muscleGroups:form.elements.namedItem('muscles').value.split(',').map(value => value.trim()).filter(Boolean).slice(0,20),
        description:form.elements.namedItem('description').value.trim(),
        notes:form.elements.namedItem('notes').value.trim(),
        measureType:CATEGORY_METRIC.has(category) ? 'cardio' : form.elements.namedItem('measureType').value,
        photoIds:[...current.photoIds],
        favorite:Boolean(previousItem?.favorite),
        createdAt:previousItem?.createdAt || Date.now()
      };
      delete item.metric; // Derive it from category/measureType on every read.
      setBusy(true);
      let saved = false;
      try {
        await writePhotos(current.staged);
        const latest = getItems();
        const matches = latest.some(value => value.id === item.id);
        commit(matches ? latest.map(value => value.id === item.id ? item : value) : [...latest,item], false);
        saved = true;
      } catch (reason) { error(reason); }
      finally { setBusy(false); }
      if (saved) {
        closeEditor();
        render();
      }
    });

    function openViewer(ids, index, label, staged) {
      if (!ids?.length) return;
      collection = { ids:[...ids], index, label, staged };
      if (!viewer.open) viewer.showModal();
      updateViewer();
    }

    async function updateViewer() {
      const current = collection;
      if (!current) return;
      const request = ++viewerRequest;
      const id = current.ids[current.index];
      const count = current.ids.length;
      viewerImage.alt = current.label;
      position.textContent = `${current.index+1} / ${count}`;
      previous.disabled = count < 2;
      next.disabled = count < 2;
      try {
        const blob = current.staged?.get(id) || await photo(id);
        if (request !== viewerRequest || !viewer.open) return;
        setImage(viewerImage,blob,true);
        if (!blob) viewerImage.alt = 'Фото недоступно';
      } catch (reason) {
        if (request === viewerRequest && viewer.open) { setImage(viewerImage,null); viewerImage.alt = 'Фото недоступно'; error(reason); }
      }
    }

    function moveViewer(delta) {
      if (!collection) return;
      collection.index = (collection.index + delta + collection.ids.length) % collection.ids.length;
      updateViewer();
    }

    viewer.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault(); moveViewer(event.key === 'ArrowLeft' ? -1 : 1);
      }
    });

    controller = {container,getItems,render,public:Object.freeze({render})};
    render();
    return controller.public;
  }

  window.FitTrackEquipment = Object.freeze({mount,list,photo,thumbnail,render:() => controller?.render()});
})();
