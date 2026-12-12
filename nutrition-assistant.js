/* Local Russian-language portion estimator. No collection, network or model API. */
(() => {
  'use strict';
  const fields = ['calories','protein','fat','carbs'];
  const labels = ['ккал','белки, г','жиры, г','углеводы, г'];
  const limits = [1000,100,100,100];
  const MAX_ITEMS=16;
  const round = x => Math.round((x + Number.EPSILON) * 10) / 10;
  const pretty = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
  const norm = text => String(text ?? '').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
  const number = value => {
    const clean=String(value ?? '').trim().replace(',','.');
    return /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(clean) ? Number(clean) : NaN;
  };
  // Rounded reference values per 100 g edible portion. Composite foods are
  // typical examples, not claims about a brand, recipe, or cooking yield.
  const table = [
    ['Пельмени мясные','пельмени|пельменей|пельменя|домашние пельмени|домашних пельменей|вареные пельмени|вареных пельменей|мясные пельмени|мясных пельменей|классические пельмени|классических пельменей',[260,10,13,26],0,'Типовой рецепт, без сметаны и масла. Начинка и варка меняют значения.'],
    ['Банан','банан|банана|бананов|бананы|банан без кожуры',[89,1.1,.3,22.8],118,'Мякоть без кожуры.'],
    ['Яблоко','яблоко|яблока|яблок|яблоки',[52,.3,.2,13.8],182,'Съедобная часть, с кожурой.'],
    ['Груша','груша|груши|груш',[57,.4,.1,15.2],178],
    ['Апельсин','апельсин|апельсина|апельсинов',[47,.9,.1,11.8],131,'Без кожуры.'],
    ['Авокадо','авокадо',[160,2,14.7,8.5],0,'Мякоть без косточки и кожуры.'],
    ['Яйцо варёное','яйцо|яйца|яиц|вареное яйцо|вареных яиц|вареные яйца|вареного яйца',[155,12.6,10.6,1.1],50,'Варёное, без скорлупы.'],
    ['Куриная грудка, готовая','куриная грудка|куриной грудки|куриную грудку|курица|курицы|курицу|курицей|куриное филе|куриного филе|грудка куриная|готовая куриная грудка|готовой куриной грудки|вареная куриная грудка|вареной куриной грудки',[165,31,3.6,0],0,'Готовая грудка без кожи, масла и соуса.'],
    ['Куриная грудка, сырая','сырая куриная грудка|сырой куриной грудки|сырое куриное филе|сырого куриного филе',[120,22.5,2.6,0]],
    ['Рис, варёный','рис|риса|вареный рис|вареного риса|белый рис|белого риса|готовый рис|готового риса',[130,2.7,.3,28.2],0,'Варёный белый рис, без масла.'],
    ['Рис, сухой','сухой рис|сухого риса|сырой рис|сырого риса',[365,7.1,.7,80]],
    ['Гречка, варёная','гречка|гречки|гречку|вареная гречка|вареной гречки|готовая гречка|готовой гречки',[92,3.4,.6,19.9],0,'Варёная, без масла.'],
    ['Гречка, сухая','сухая гречка|сухой гречки|сырая гречка|сырой гречки',[346,11.7,2.7,75]],
    ['Овсяные хлопья, сухие','овсяные хлопья|овсяных хлопьев|сухая овсянка|сухой овсянки|геркулес|геркулеса',[379,13.2,6.5,67.7],0,'Вес до варки.'],
    ['Овсяная каша на воде','овсяная каша на воде|овсяной каши на воде|овсянка на воде|овсянки на воде',[71,2.5,1.5,12],0,'Без сахара, молока и масла.'],
    ['Макароны, варёные','макароны|макарон|вареные макароны|вареных макарон|готовые макароны|готовых макарон',[158,5.8,.9,30.9],0,'Варёные, без соуса и масла.'],
    ['Макароны, сухие','сухие макароны|сухих макарон',[371,13,1.5,74.7]],
    ['Картофель, варёный','картофель|картофеля|картошка|картошки|вареный картофель|вареного картофеля|вареная картошка|вареной картошки',[87,1.9,.1,20.1],0,'Варёный, без масла.'],
    ['Молоко 2,5%','молоко|молока|молоко 2.5%|молока 2.5%',[52,3,2.5,4.7],0,'Пример для молока 2,5%.',1.03],
    ['Йогурт натуральный','йогурт натуральный|натуральный йогурт|натурального йогурта|йогурт без сахара|йогурта без сахара',[61,3.5,3.3,4.7],0,'Натуральный, без наполнителей и сахара.'],
    ['Сметана 20%','сметана|сметаны|сметану|сметаной|сметана 20%|сметаны 20%',[204,2.8,20,3.2],0,'Пример для сметаны 20%.'],
    ['Творог 5%','творог|творога|творог 5%|творога 5%',[121,17,5,1.8],0,'Пример для творога 5%.'],
    ['Хлеб пшеничный','белый хлеб|белого хлеба|хлеб|хлеба|батон|батона',[266,8.9,3.3,49.4],0,'Пшеничный хлеб. Для другого сорта сверь этикетку.'],
    ['Помидор','помидор|помидоры|помидора|помидоров|томат|томата|томаты|томатов',[18,.9,.2,3.9],0,'Свежий.'],
    ['Огурец','огурец|огурца|огурцов|огурцы',[15,.7,.1,3.6],0,'Свежий, с кожурой.'],
    ['Лосось, готовый','лосось|лосося|семга|семги|готовый лосось|готового лосося',[206,22.1,12.4,0],0,'Готовый атлантический лосось, без добавленного масла.'],
    ['Масло оливковое','оливковое масло|оливкового масла',[884,0,100,0],0,'Масса масла, не блюда.'],
    ['Масло сливочное','сливочное масло|сливочного масла',[717,.9,81.1,.1]],
    ['Сахар','сахар|сахара',[387,0,0,100]],
    ['Вода','вода|воды|воду',[0,0,0,0],0,'Без добавок.',1]
  ].map(([name,aliases,per100,piece=0,note='',density=0])=>({name,aliases:aliases.split('|'),per100,piece,note,density}));
  const alias = new Map(table.flatMap(item=>item.aliases.map(key=>[key,item])));
  const massRe = /(?:^|[^\p{L}\p{N}.,+\-–—])(\d+(?:[.,]\d+)?)\s*(килограммов|килограмма|килограмм|граммов|грамма|грамм|кг|г|гр\.?|мл|миллилитров|л|литров|литра|литр|kg|g|ml)(?![\p{L}\p{N}])/giu;
  const unitsKg = /^(?:кг|kg|килограмм.*)$/;
  const unitsMl = /^(?:мл|ml|миллилитров)$/;
  const unitsL = /^(?:л|литр.*)$/;
  const intro = /^(?:(?:пожалуйста|посчитай|рассчитай|оцени|кбжу|сколько кбжу|сколько калорий|в|я|съел[аи]?|выпил[аи]?|примерно|около|где-то)(?=[\s,!:])(?:[\s,!:]+))+/u;
  const cleanName = value => norm(value).replace(/[«»"?!]/g,'').replace(/^[\s,.?:]+|[\s,.?:]+$/g,'').replace(/(\d),(\d)/g,'$1.$2').replace(/\s+/g,' ');
  function ingredient(raw) {
    const phrase = norm(raw).replace(intro,'').trim();
    const measurements = [...phrase.matchAll(massRe)];
    let name=phrase, grams=null, assumption='', error='';
    if (measurements.length > 1 || /(?:\d\s*[-–—/]\s*\d|\d\s+или\s+\d)/u.test(phrase)) {
      return {raw,name:raw,grams:null,per100:[null,null,null,null],assumption:'',issue:'Укажи один вес, не диапазон.',known:false};
    }
    const measurement=measurements[0];
    let count=null;
    if (measurement) name=phrase.slice(0,measurement.index)+' '+phrase.slice(measurement.index+measurement[0].length);
    else {
      const match=phrase.match(/^(\d+(?:[.,]\d+)?)\s+(?:(?:штук[аи]?|шт\.?)\s+)?(.+)$/u);
      if (match) { count=number(match[1]); name=match[2]; }
      else {
        const words={один:1,одна:1,одно:1,два:2,две:2,три:3,четыре:4,пять:5};
        const word=phrase.match(/^(один|одна|одно|два|две|три|четыре|пять)\s+(.+)$/u);
        if (word) { count=words[word[1]]; name=word[2]; }
      }
    }
    name=cleanName(name);
    const item=alias.get(name);
    if (measurement) {
      const amount=number(measurement[1]), unit=norm(measurement[2]);
      if (unitsMl.test(unit) || unitsL.test(unit)) {
        if (item?.density) {
          grams=round(amount*item.density*(unitsL.test(unit)?1000:1));
          assumption='Объём переведён в граммы приблизительно.';
        } else error='Укажи массу в граммах: объём без плотности не пересчитать.';
      } else grams=amount*(unitsKg.test(unit)?1000:1);
    } else if (count !== null && item?.piece && Number.isInteger(count) && count>0) {
      grams=count*item.piece;
      assumption='Вес посчитан по типичному размеру штуки. Проверь порцию.';
    }
    if (!Number.isFinite(grams) || grams<0.1 || grams>10000) {
      if (grams!==null) error='Вес должен быть от 0,1 до 10 000 г.';
      grams=null;
    }
    if (!grams && !error) error='Укажи вес порции в граммах.';
    if (!item) error=[error,'Нет в локальном справочнике. Впиши значения на 100 г с упаковки или измени название в запросе.'].filter(Boolean).join(' ');
    return {
      raw,name:item?.name || name || 'Продукт',grams,per100:item ? [...item.per100] : [null,null,null,null],
      assumption:[item?.note,assumption].filter(Boolean).join(' '),approximatePortion:Boolean(assumption),issue:error,
      known:Boolean(item)
    };
  }
  function parse(text) {
    if (String(text).length>420) return {rows:[],error:'Сократи запрос до 420 символов.'};
    const phrase=norm(text).replace(intro,'');
    const parts=[];
    let start=0;
    for (const match of phrase.matchAll(/\r?\n|;|\+|,|\s+(?:и|с|со)\s+/giu)) {
      if (match[0]===',' && /\d/.test(phrase[match.index-1] || '') && /\d/.test(phrase[match.index+1] || '')) continue;
      const item=phrase.slice(start,match.index).trim();
      if (item) parts.push(item);
      start=match.index+match[0].length;
    }
    const last=phrase.slice(start).trim();
    if (last) parts.push(last);
    if (parts.length>MAX_ITEMS) return {rows:[],error:'Можно посчитать не больше 16 продуктов за раз.'};
    if (!parts.length) return {rows:[],error:'Напиши название продукта и вес.'};
    return {rows:parts.map(ingredient),error:''};
  }
  function calculate(rows) {
    if (!Array.isArray(rows) || !rows.length || rows.length>MAX_ITEMS) return null;
    const entries=[];
    for (const row of rows) {
      const g=number(row.grams), name=String(row.name || '').trim().slice(0,100);
      if (!name || !Number.isFinite(g) || g<0.1 || g>10000 || !Array.isArray(row.per100) || row.per100.length!==4) return null;
      const n=row.per100.map(number);
      if (n.some((v,i)=>!Number.isFinite(v) || v<0 || v>limits[i])) return null;
      if (n[1]+n[2]+n[3]>101) return null;  // leave a small rounding tolerance
      entries.push({
        name,grams:g,estimated:Boolean(row.estimated ?? row.known ?? row.approximatePortion),
        ...Object.fromEntries(fields.map((key,i)=>[key,round(n[i]*g/100)]))
      });
    }
    return {entries,totals:Object.fromEntries(fields.map(k=>[k,round(entries.reduce((sum,row)=>sum+row[k],0))]))};
  }
  function mount(form,{save,notify=()=>{}}) {
    const input=form.querySelector('#portion-assistant-text'), results=form.querySelector('#portion-assistant-review'),
      feedback=form.querySelector('#portion-assistant-status'), total=form.querySelector('#portion-assistant-total'),
      add=form.querySelector('#portion-assistant-add');
    let review=[];
    function elem(tag,text='') { const el=document.createElement(tag); el.textContent=text; return el; }
    function edit(parent,label,value,{min,max}={}) {
      const wrap=elem('label');
      wrap.append(elem('span',label));
      const control=elem('input');
      control.value=value ?? ''; control.required=true;
      if (min!==undefined) { control.type='number'; control.inputMode='decimal'; control.min=min; control.max=max; control.step='any'; }
      else { control.maxLength=100; }
      wrap.append(control);parent.append(wrap);return control;
    }
    function entered() {
      return review.map(row=>({name:row.name.value,grams:row.mass.value,
        estimated:row.known || row.assumption,per100:row.fields.map(el=>el.value)}));
    }
    function output(v) {
      return `≈ ${pretty.format(v.calories)} ккал · Б ${pretty.format(v.protein)} г · Ж ${pretty.format(v.fat)} г · У ${pretty.format(v.carbs)} г`;
    }
    function update() {
      const calculation=calculate(entered());
      add.disabled=!calculation;
      total.textContent=calculation?output(calculation.totals)
        : review.length ? 'Заполни вес и все четыре значения для каждого продукта, чтобы увидеть итог.' : '';
      // Keep working through incomplete rows without replacing their user-edited inputs.
      const edited=entered();
      for (let i=0;i<review.length;i++) {
        const row=review[i], one=calculate([edited[i]]);
        row.summary.textContent=one?output(one.totals):'Нет полной оценки';
        row.summary.classList.toggle('is-ready',Boolean(one));
      }
    }
    function clear() { review=[];results.replaceChildren();total.textContent='';add.disabled=true; }
    input.addEventListener('input',()=>{
      if (review.length) { clear(); feedback.textContent='Текст изменился. Нажми «Рассчитать», чтобы обновить оценку.'; }
    });
    results.addEventListener('input',update);
    form.addEventListener('submit',event=>{
      event.preventDefault();
      clear();
      const parsed=parse(input.value);
      feedback.textContent=parsed.error || 'Проверь продукт, вес и значения на 100 г. Ничего ещё не добавлено.';
      for (let i=0;i<parsed.rows.length;i++) {
        const row=parsed.rows[i], card=elem('fieldset');
        card.className='portion-review-card';
        card.append(elem('legend',`Продукт ${i+1}`));
        const name=edit(card,'Название',row.name), mass=edit(card,'Вес порции, г',row.grams,{min:0.1,max:10000});
        const heading=elem('p','На 100 г продукта'); heading.className='muted'; card.append(heading);
        const metrics=elem('div'); metrics.className='portion-metrics';
        const controls=fields.map((_,j)=>edit(metrics,labels[j],row.per100[j],{min:0,max:limits[j]}));
        card.append(metrics);
        if (row.assumption || row.issue) { const note=elem('p',[row.assumption,row.issue].filter(Boolean).join(' '));note.className='api-note';card.append(note); }
        const summary=elem('strong'); summary.className='portion-row-total'; card.append(summary);
        results.append(card);
        review.push({name,mass,fields:controls,summary,known:row.known,assumption:Boolean(row.assumption)});
      }
      update();
    });
    add.addEventListener('click',()=>{
      const plan=calculate(entered());
      if (!plan) { update(); return; }
      add.disabled=true;
      if (!save(plan.entries)) { update(); return; }
      clear(); input.value='';
      feedback.textContent='Записи добавлены в дневник.';
      notify('Оценка КБЖУ записана.');
    });
  }
  const api=Object.freeze({parse,calculate,mount});
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  if (typeof window!=='undefined') window.FitTrackPortionAssistant=api;
})();
