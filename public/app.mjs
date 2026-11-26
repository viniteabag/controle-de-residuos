import * as identity from './vendor/netlify/identity.mjs';
import * as dataStore from './storage.mjs';
import { parseTicket, rowsFromItems } from './ticket.mjs';

const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
let stock = [];
let signedIn = false;

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value !== undefined && value !== null) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function notify(message, error = false) {
  $('notice').textContent = message;
  $('notice').dataset.error = error;
  $('notice').hidden = !message;
}

async function run(control, work) {
  control.disabled = true;
  notify('');
  try {
    await work();
  } catch (error) {
    notify(error.message || 'Não foi possível concluir a operação.', true);
  } finally {
    control.disabled = false;
  }
}

function show(view) {
  $('dashboard').hidden = view !== 'dashboard';
  $('admin').hidden = view !== 'admin';
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function graph(id, rows, unit) {
  const target = $(id);
  target.replaceChildren();
  const items = rows.filter(row => row.balance > 0).sort((a, b) => b.balance - a.balance);
  if (items.length === 0) {
    target.append(node('p', 'Nenhum resíduo com saldo nesta unidade.'));
    return;
  }
  for (const item of items) {
    const line = node('div');
    const label = node('div', null, 'bar-label');
    label.append(node('span', item.name), node('strong', fmt.format(item.balance) + ' ' + unit));
    const track = node('div', null, 'track');
    track.setAttribute('aria-hidden', 'true');
    const fill = node('div', null, 'fill');
    fill.style.width = (100 * item.balance / items[0].balance) + '%';
    track.append(fill);
    line.append(label, track);
    target.append(line);
  }
}

function residueOptions(select, kgOnly = false) {
  const previous = select.value;
  select.replaceChildren(new Option('Selecione um resíduo', ''));
  for (const item of stock) {
    if (!kgOnly || item.unit === 'kg') select.add(new Option(item.name + ' · ' + item.unit, item.id));
  }
  if (Array.from(select.options).some(option => option.value === previous)) select.value = previous;
}

function updateAmount() {
  const form = $('movement');
  const item = stock.find(row => String(row.id) === form.elements.residue.value);
  const amount = form.elements.amount;
  amount.min = item?.unit === 'un' ? '1' : '0.001';
  amount.step = amount.min;
  $('amount-label').firstChild.nodeValue = item ? 'Valor (' + item.unit + ')' : 'Valor';
}

async function refreshStock() {
  stock = dataStore.listStock();
  const weight = stock.filter(row => row.unit === 'kg');
  const units = stock.filter(row => row.unit === 'un');
  const kg = weight.reduce((sum, row) => sum + row.balance, 0);
  $('kg').textContent = fmt.format(kg) + ' kg';
  $('ton').textContent = fmt.format(kg / 1000) + ' t';
  $('units').textContent = fmt.format(units.reduce((sum, row) => sum + row.balance, 0)) + ' un';
  $('types').textContent = stock.filter(row => row.balance > 0).length;
  graph('weight-chart', weight, 'kg');
  graph('unit-chart', units, 'un');
  residueOptions($('movement').elements.residue);
  updateAmount();
}

function table(target, headers, lines, empty) {
  target.replaceChildren();
  if (lines.length === 0) {
    target.append(node('p', empty));
    return;
  }
  const result = node('table');
  const head = result.createTHead().insertRow();
  for (const title of headers) {
    const cell = node('th', title);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = result.createTBody();
  for (const values of lines) {
    const row = body.insertRow();
    for (const value of values) {
      const cell = row.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
    }
  }
  target.append(result);
}

function action(label, work) {
  const button = node('button', label, 'outline');
  button.type = 'button';
  button.addEventListener('click', () => run(button, work));
  return button;
}

function ticketActions(ticket) {
  const wrap = node('div');
  wrap.append(action('Baixar PDF', async () => {
    const bytes = Uint8Array.from(atob(ticket.pdf), character => character.charCodeAt(0));
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = node('a');
    link.href = url;
    link.download = 'pesagem-' + (ticket.number || 'pendente') + '.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }));
  if (ticket.status === 'posted') {
    wrap.append(action('Desfazer', async () => {
      if (!window.confirm('Estornar a pesagem ' + ticket.number + '?')) return;
      await dataStore.reverseTicket(ticket.id);
      await reloadAfter('Entrada estornada.');
    }));
  }
  if (ticket.status === 'pending') {
    const details = node('details');
    details.append(node('summary', 'Corrigir pendência'));
    const form = node('form');
    const number = node('input');
    number.required = true;
    number.pattern = '[0-9]{1,30}';
    number.inputMode = 'numeric';
    number.value = ticket.number || '';
    const residue = node('select');
    residue.required = true;
    residueOptions(residue, true);
    const matched = stock.find(row => row.unit === 'kg' && row.name.toUpperCase() === ticket.product?.toUpperCase());
    if (matched) residue.value = matched.id;
    const kg = node('input');
    kg.type = 'number';
    kg.required = true;
    kg.min = '0.001';
    kg.step = '0.001';
    kg.value = ticket.kg ?? '';
    for (const [label, field] of [['Nº da pesagem', number], ['Resíduo', residue], ['Peso em kg', kg]]) {
      const wrapper = node('label', label);
      wrapper.append(field);
      form.append(wrapper);
    }
    const submit = node('button', 'Lançar ticket corrigido', 'primary');
    form.append(submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      run(submit, async () => {
        await dataStore.resolveTicket(
          ticket.id, number.value.replace(/^0+(?=\d)/, ''), residue.value, Number(kg.value),
        );
        await reloadAfter('Ticket regularizado e peso lançado.');
      });
    });
    details.append(form);
    wrap.append(details);
  }
  return wrap;
}

async function refreshHistory() {
  const state = dataStore.snapshot();
  const tickets = state.tickets.slice(0, 50);
  const movements = state.movements.slice(0, 50);
  const statuses = { posted: 'Lançado', pending: 'Pendente', reversed: 'Estornado' };
  const catalog = new Map(stock.map(row => [row.id, row]));
  table($('tickets'), ['Recebido em', 'Pesagem', 'Resíduo', 'Peso', 'Situação', 'Ações'], tickets.map(ticket => {
    const status = node('div', statuses[ticket.status]);
    if (ticket.status === 'pending') status.append(node('small', ticket.reason));
    return [date.format(new Date(ticket.created_at)), ticket.number,
      catalog.get(ticket.residue_id)?.name || ticket.product,
      ticket.kg == null ? null : fmt.format(ticket.kg) + ' kg', status, ticketActions(ticket)];
  }), 'Nenhum ticket importado.');
  table($('movements'), ['Data', 'Resíduo', 'Movimento', 'Referência'], movements.map(item => {
    const residue = catalog.get(item.residue_id);
    return [date.format(new Date(item.created_at)), residue?.name,
      (item.delta > 0 ? '+' : '') + fmt.format(item.delta) + ' ' + (residue?.unit || ''), item.note];
  }), 'Nenhuma movimentação registrada.');
}

async function reloadAfter(message) {
  try {
    await refreshStock();
    await refreshHistory();
    notify(message);
  } catch {
    notify(message + ' Atualize a página para recarregar os dados.', true);
  }
}

function submit(id, work) {
  $(id).addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    run(form.querySelector('button'), () => work(data, form));
  });
}

async function readTicket(bytes) {
  const pdf = await import('./vendor/pdfjs/pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const standardFontDataUrl = new URL('./vendor/pdfjs/standard_fonts/', import.meta.url).href;
  const task = pdf.getDocument({ data: bytes, isEvalSupported: false, standardFontDataUrl });
  try {
    const document = await task.promise;
    if (document.numPages !== 1) return { reason: 'O arquivo precisa conter um único ticket de uma página.' };
    const page = await document.getPage(1);
    const content = await page.getTextContent();
    return parseTicket(rowsFromItems(content.items));
  } catch {
    return { reason: 'Não foi possível ler o texto selecionável do PDF.' };
  } finally {
    await task.destroy().catch(() => {});
  }
}

function showAccess(mode = 'signin') {
  signedIn = false;
  show(null);
  stock = [];
  for (const id of ['tickets', 'movements', 'weight-chart', 'unit-chart']) $(id).replaceChildren();
  for (const id of ['nav', 'logout', 'local-note']) $(id).hidden = true;
  $('access').hidden = false;
  for (const id of ['signin', 'reset-request', 'new-password']) $(id).hidden = id !== mode;
  $('reset-toggle').hidden = mode === 'new-password';
  $('reset-toggle').textContent = mode === 'reset-request' ? 'Voltar ao login' : 'Esqueci minha senha';
}

async function openPanel() {
  await refreshStock();
  signedIn = true;
  $('access').hidden = true;
  for (const id of ['nav', 'logout', 'local-note']) $(id).hidden = false;
  show('dashboard');
}

async function init() {
  let callback;
  $('reset-toggle').addEventListener('click', () => {
    notify('');
    showAccess($('reset-request').hidden ? 'reset-request' : 'signin');
  });
  submit('signin', async (data, form) => {
    try {
      await identity.login(data.get('email').trim(), data.get('password'));
    } catch (error) {
      if (error.name === 'MissingIdentityError') throw new Error('Ative o Netlify Identity nas configurações do site.');
      throw new Error('Não foi possível entrar. Confira suas credenciais e se o Netlify Identity está ativo.');
    }
    form.reset();
    await openPanel();
  });
  submit('reset-request', async (data, form) => {
    await identity.requestPasswordRecovery(data.get('email').trim());
    form.reset();
    showAccess();
    notify('Confira seu e-mail para continuar a recuperação da senha.');
  });
  submit('new-password', async (data, form) => {
    const password = data.get('password');
    if (callback?.type === 'invite') await identity.acceptInvite(callback.token, password);
    else if (callback?.type === 'recovery') await identity.updateUser({ password });
    else throw new Error('Abra novamente o link recebido por e-mail.');
    callback = null;
    form.reset();
    await openPanel();
  });
  $('logout').addEventListener('click', event => run(event.currentTarget, async () => {
    await identity.logout();
    showAccess();
  }));
  identity.onAuthChange(event => {
    if (event === 'logout') showAccess();
  });
  for (const button of document.querySelectorAll('[data-view]')) {
    button.addEventListener('click', () => run(button, async () => {
      await refreshStock();
      if (button.dataset.view === 'admin') await refreshHistory();
      show(button.dataset.view);
    }));
  }
  $('refresh').addEventListener('click', event => run(event.currentTarget, refreshStock));
  $('movement').elements.residue.addEventListener('change', updateAmount);

  submit('residue', async (data, form) => {
    await dataStore.addResidue(data.get('name'), data.get('unit'));
    form.reset();
    await reloadAfter('Resíduo cadastrado.');
  });
  submit('movement', async (data, form) => {
    const delta = Number(data.get('amount')) * Number(data.get('direction'));
    await dataStore.addMovement(data.get('residue'), delta, data.get('note'));
    form.reset();
    await reloadAfter('Movimentação registrada.');
  });
  submit('upload', async (data, form) => {
    const file = data.get('ticket');
    if (!file.size || file.size > 1024 * 1024) throw new Error('Selecione um PDF de até 1 MB.');
    const bytes = await file.arrayBuffer();
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') throw new Error('O arquivo selecionado não é um PDF válido.');
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte =>
      byte.toString(16).padStart(2, '0')).join('');
    const parsed = await readTicket(bytes);
    const pdf = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(new Error('Não foi possível ler o arquivo original.'));
      reader.readAsDataURL(file);
    });
    if (!signedIn) throw new Error('Entre novamente para importar o ticket.');
    const result = await dataStore.importTicket(parsed, hash, pdf);
    form.reset();
    if (result === 'duplicate') return reloadAfter('Ticket duplicado. O saldo não foi alterado.');
    await reloadAfter(result.status === 'posted'
      ? 'Pesagem ' + parsed.number + ' lançada. Entrada de ' + fmt.format(parsed.kg) + ' kg de ' + result.residueName + '.'
      : 'Ticket pendente. Consulte Últimas entradas de documentos.');
  });

  window.addEventListener('storage', event => {
    if (signedIn && (event.key === 'controle-catre:v2' || event.key === null)) reloadAfter('Estoque atualizado em outra aba.');
  });
  showAccess();
  if (window.location.hash) callback = await identity.handleAuthCallback();
  if (callback?.type === 'invite' || callback?.type === 'recovery') {
    showAccess('new-password');
  } else if (await identity.getUser()) {
    await openPanel();
  }
}

init().catch(error => notify(error.message || 'Falha ao iniciar a plataforma.', true));
