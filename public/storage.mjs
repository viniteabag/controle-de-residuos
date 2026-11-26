const key = 'controle-catre:v2';
const scale = 1000;

function read() {
  const json = localStorage.getItem(key);
  return json ? JSON.parse(json) : { residues: [], movements: [], tickets: [] };
}

export function snapshot() {
  return read();
}

async function update(change) {
  const commit = () => {
    const state = read();
    const result = change(state);
    if (result === 'duplicate') return result;
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch (error) {
      if (error.name === 'QuotaExceededError') {
        throw new Error('Armazenamento do navegador cheio. A operação não foi registrada.');
      }
      throw new Error('O navegador bloqueou o armazenamento. A operação não foi registrada.');
    }
    return result;
  };
  if (!navigator.locks) {
    throw new Error('Use uma versão atual do Chrome, Edge, Firefox ou Safari em HTTPS ou localhost.');
  }
  return navigator.locks.request(key, commit);
}

const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
const now = () => new Date().toISOString();
const balance = (state, id) => state.movements.reduce((sum, move) =>
  move.residue_id === id ? sum + Math.round(move.delta * scale) : sum, 0);
const record = (state, residue_id, delta, note) =>
  state.movements.unshift({ residue_id, delta, note, created_at: now() });

export function listStock() {
  const state = read();
  return state.residues.map(item => ({ ...item, balance: balance(state, item.id) / scale }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function addResidue(name, unit) {
  return update(state => {
    if (!name.trim() || !['kg', 'un'].includes(unit)) throw new Error('Informe um nome e uma unidade válidos.');
    if (state.residues.some(item => normalize(item.name) === normalize(name))) {
      throw new Error('Já existe um resíduo com esse nome.');
    }
    state.residues.push({ id: crypto.randomUUID(), name: name.trim(), unit });
  });
}

function validAmount(value, unit) {
  return Number.isFinite(value) && value !== 0 && Math.abs(value) < 1e12
    && (unit === 'un' ? Number.isInteger(value) : Number(value.toFixed(3)) === value);
}

export function addMovement(id, delta, note) {
  return update(state => {
    const item = state.residues.find(row => row.id === id);
    if (!item || !validAmount(delta, item.unit)) throw new Error('Informe um valor válido para a unidade deste resíduo.');
    if (balance(state, id) + Math.round(delta * scale) < 0) throw new Error('A saída excede o saldo disponível.');
    record(state, id, delta, note.trim());
  });
}

export function importTicket(parsed, hash, pdf) {
  return update(state => {
    if (state.tickets.some(ticket => ticket.hash === hash || (parsed.number && ticket.number === parsed.number))) {
      return 'duplicate';
    }
    const matches = parsed.product ? state.residues.filter(row =>
      normalize(row.name) === normalize(parsed.product)) : [];
    let residue = matches.length === 1 && matches[0].unit === 'kg' ? matches[0] : null;
    let reason = parsed.reason || null;
    if (!reason && !residue && matches.length) {
      reason = matches.length > 1 ? 'Mais de um cadastro corresponde ao produto.' :
        'O produto está cadastrado em unidades. Revise o ticket antes de lançar.';
    }
    if (!reason && !residue) {
      const name = parsed.product?.trim();
      if (!name || name.length > 150) {
        reason = 'Descrição do produto ausente ou inválida.';
      } else {
        residue = { id: crypto.randomUUID(), name, unit: 'kg' };
        state.residues.push(residue);
      }
    }
    const status = reason ? 'pending' : 'posted';
    state.tickets.unshift({
      id: crypto.randomUUID(), hash, pdf, number: parsed.number, product: parsed.product,
      kg: parsed.kg, reason, status, residue_id: residue?.id, created_at: now(),
    });
    if (status === 'posted') record(state, residue.id, parsed.kg, 'Importação de ticket');
    return { status, residueName: residue?.name };
  });
}

export function resolveTicket(id, number, residueId, kg) {
  return update(state => {
    const ticket = state.tickets.find(item => item.id === id && item.status === 'pending');
    if (!ticket) throw new Error('Este ticket já foi processado.');
    if (!/^\d{1,30}$/.test(number) || kg <= 0 || !validAmount(kg, 'kg')) {
      throw new Error('Confira o número da pesagem e o peso em kg.');
    }
    if (!state.residues.some(item => item.id === residueId && item.unit === 'kg')) {
      throw new Error('Selecione um resíduo cadastrado em kg.');
    }
    if (state.tickets.some(item => item.id !== id && item.number === number)) {
      throw new Error('Já existe um ticket com esse número de pesagem.');
    }
    Object.assign(ticket, { number, residue_id: residueId, kg, status: 'posted' });
    record(state, residueId, kg, 'Regularização de ticket pendente');
  });
}

export function reverseTicket(id) {
  return update(state => {
    const ticket = state.tickets.find(item => item.id === id && item.status === 'posted');
    if (!ticket) throw new Error('Entrada indisponível para estorno.');
    if (balance(state, ticket.residue_id) < Math.round(ticket.kg * scale)) {
      throw new Error('O estorno deixaria o estoque negativo. Confira as saídas já registradas.');
    }
    record(state, ticket.residue_id, -ticket.kg, 'Estorno de ticket');
    ticket.status = 'reversed';
    ticket.reversed_at = now();
  });
}
