const FILE_CONFIG = {
  png: { mime: 'image/png', label: 'Imagens PNG' },
  jpeg: { mime: 'image/jpeg', label: 'Imagens JPEG' },
  bmp: { mime: 'image/bmp', label: 'Imagens BMP' },
  svg: { mime: 'image/svg+xml', label: 'Gráficos SVG' },
  doc: { mime: 'application/msword', label: 'Documentos Word' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'Documentos Word OOXML',
  },
  pdf: { mime: 'application/pdf', label: 'Documentos PDF' },
  xml: { mime: 'application/xml', label: 'Documentos XML' },
  xls: { mime: 'application/vnd.ms-excel', label: 'Planilhas Excel' },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    label: 'Planilhas Excel OOXML',
  },
  ppt: { mime: 'application/vnd.ms-powerpoint', label: 'Apresentações PowerPoint' },
  pptx: {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    label: 'Apresentações PowerPoint OOXML',
  },
  exe: { mime: 'application/octet-stream', label: 'Executáveis EXE' },
};

const UNIT_MULTIPLIERS = {
  KB: 1024,
  MB: 1024 * 1024,
};

const CHUNK_SIZE = 1024 * 1024;
const textEncoder = new TextEncoder();

let toastTimeoutId = null;
const sessionHistory = [];

function calculateTargetBytes(value, unit) {
  const numericValue = Number(value);
  const multiplier = UNIT_MULTIPLIERS[unit] || UNIT_MULTIPLIERS.MB;
  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return 0;
  }
  return Math.max(1, Math.round(numericValue * multiplier));
}

function buildPaddedMarkupParts(prefix, suffix, targetBytes) {
  const prefixBytes = textEncoder.encode(prefix);
  const suffixBytes = textEncoder.encode(suffix);
  const minLength = prefixBytes.length + suffixBytes.length;

  if (targetBytes <= minLength) {
    const combined = new Uint8Array(minLength);
    combined.set(prefixBytes, 0);
    combined.set(suffixBytes, prefixBytes.length);
    return [combined.slice(0, targetBytes)];
  }

  const paddingNeeded = targetBytes - minLength;
  const commentOpen = textEncoder.encode('\n<!-- ');
  const commentClose = textEncoder.encode(' -->');
  const commentOverhead = commentOpen.length + commentClose.length;

  if (paddingNeeded <= commentOverhead) {
    return [
      prefixBytes,
      new Uint8Array(paddingNeeded).fill(32),
      suffixBytes,
    ];
  }

  const parts = [prefixBytes, commentOpen];
  let remaining = paddingNeeded - commentOverhead;
  const spaceChunk = new Uint8Array(Math.min(CHUNK_SIZE, remaining)).fill(48);

  while (remaining > 0) {
    const current = Math.min(CHUNK_SIZE, remaining);
    parts.push(current === spaceChunk.length ? spaceChunk : spaceChunk.subarray(0, current));
    remaining -= current;
  }

  parts.push(commentClose, suffixBytes);
  return parts;
}

function buildFileParts(tipo, targetBytes, sizeLabel) {
  if (tipo === 'xml') {
    const today = new Date().toISOString().split('T')[0];
    const prefix =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<arquivo>\n` +
      `  <tamanho>${sizeLabel}</tamanho>\n` +
      `  <bytes>${targetBytes}</bytes>\n` +
      `  <autor>Hugo Henrique</autor>\n` +
      `  <data>${today}</data>`;
    const suffix = `\n</arquivo>\n`;
    return buildPaddedMarkupParts(prefix, suffix, targetBytes);
  }

  if (tipo === 'svg') {
    const prefix =
      `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40">` +
      `<rect width="120" height="40" fill="#f5f5f4"/>` +
      `<text x="10" y="24" font-family="monospace" font-size="12" fill="#18181b">${sizeLabel}</text>`;
    const suffix = `</svg>`;
    return buildPaddedMarkupParts(prefix, suffix, targetBytes);
  }

  const parts = [];
  let remaining = targetBytes;
  const chunk = new Uint8Array(Math.min(CHUNK_SIZE, remaining));

  while (remaining > 0) {
    const current = Math.min(CHUNK_SIZE, remaining);
    parts.push(current === chunk.length ? chunk : new Uint8Array(current));
    remaining -= current;
  }

  return parts;
}

function sanitizeBaseName(rawName) {
  const cleaned = (rawName || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '_');
  return cleaned || 'arquivo';
}

function formatBytes(bytes) {
  return new Intl.NumberFormat('pt-BR').format(bytes) + ' bytes';
}

function updateReadoutAndPresets() {
  const tamanhoInput = document.getElementById('tamanho');
  const unidadeSelect = document.getElementById('unidade');
  const bytesPreview = document.getElementById('bytesPreview');
  const sizeWarning = document.getElementById('sizeWarning');
  if (!tamanhoInput || !unidadeSelect || !bytesPreview) return;

  const targetBytes = calculateTargetBytes(tamanhoInput.value, unidadeSelect.value);
  bytesPreview.textContent = targetBytes > 0 ? formatBytes(targetBytes) : 'Tamanho inválido';

  if (sizeWarning) {
    sizeWarning.hidden = targetBytes <= 500 * 1024 * 1024;
  }

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    const matches =
      Number(btn.dataset.size) === Number(tamanhoInput.value) &&
      btn.dataset.unit === unidadeSelect.value;
    btn.classList.toggle('is-active', matches);
  });
}

function renderHistory() {
  const section = document.getElementById('historySection');
  const list = document.getElementById('historyList');
  if (!section || !list) return;

  section.hidden = sessionHistory.length === 0;
  list.innerHTML = '';

  sessionHistory.forEach((entry) => {
    const li = document.createElement('li');
    li.className = 'history-item';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'history-item__name';
    nameSpan.textContent = entry.name;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'history-item__meta';
    metaSpan.textContent = `${entry.sizeText} · ${entry.time}`;

    li.append(nameSpan, metaSpan);
    list.appendChild(li);
  });
}

function addHistoryEntry(name, bytes) {
  const time = new Date().toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  sessionHistory.unshift({ name, sizeText: formatBytes(bytes), time });
  if (sessionHistory.length > 8) {
    sessionHistory.pop();
  }
  renderHistory();
}

function mostrarAlerta(mensagem, tone = 'info') {
  const alertBox = document.getElementById('alert');
  if (!alertBox) return;

  if (toastTimeoutId) {
    clearTimeout(toastTimeoutId);
  }

  alertBox.textContent = mensagem;
  alertBox.className = `toast ${tone === 'success' ? 'toast--success' : tone === 'error' ? 'toast--error' : ''}`;
  alertBox.hidden = false;

  toastTimeoutId = setTimeout(() => {
    alertBox.hidden = true;
    toastTimeoutId = null;
  }, 3200);
}

function triggerFallbackDownload(blob, nomeArquivo) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function setFormatButtonsDisabled(disabled) {
  document.querySelectorAll('.format-btn').forEach((btn) => {
    btn.disabled = disabled;
  });
}

async function gerarArquivo(tipo) {
  const config = FILE_CONFIG[tipo];
  if (!config) {
    mostrarAlerta('Tipo de arquivo não suportado.', 'error');
    return;
  }

  const tamanhoInput = document.getElementById('tamanho');
  const unidadeSelect = document.getElementById('unidade');
  const nomeInput = document.getElementById('nomeArquivo');

  const rawValue = parseFloat(tamanhoInput.value);
  const unit = unidadeSelect.value || 'MB';
  const targetBytes = calculateTargetBytes(rawValue, unit);

  if (targetBytes <= 0) {
    mostrarAlerta('Por favor, insira um tamanho válido maior que zero.', 'error');
    tamanhoInput.focus();
    return;
  }

  const baseName = sanitizeBaseName(nomeInput ? nomeInput.value : 'arquivo');
  const sizeLabel = `${rawValue}${unit}`;
  const nomeArquivo = `${baseName}_${sizeLabel}.${tipo}`;

  setFormatButtonsDisabled(true);

  try {
    const parts = buildFileParts(tipo, targetBytes, sizeLabel);
    const blob = new Blob(parts, { type: config.mime });

    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const fileHandle = await window.showSaveFilePicker({
          suggestedName: nomeArquivo,
          types: [
            {
              description: config.label,
              accept: { [config.mime]: [`.${tipo}`] },
            },
          ],
        });

        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        addHistoryEntry(nomeArquivo, blob.size);
        mostrarAlerta(`Arquivo ${nomeArquivo} salvo (${formatBytes(blob.size)}).`, 'success');
        return;
      } catch (pickerError) {
        if (pickerError && pickerError.name === 'AbortError') {
          mostrarAlerta('Salvamento cancelado.', 'info');
          return;
        }
        if (!pickerError || pickerError.name !== 'SecurityError') {
          throw pickerError;
        }
      }
    }

    triggerFallbackDownload(blob, nomeArquivo);
    addHistoryEntry(nomeArquivo, blob.size);
    mostrarAlerta(`Download iniciado: ${nomeArquivo} (${formatBytes(blob.size)}).`, 'success');
  } catch (error) {
    console.error('Erro ao gerar o arquivo:', error);
    mostrarAlerta('Não foi possível gerar ou salvar o arquivo.', 'error');
  } finally {
    setFormatButtonsDisabled(false);
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    const yearEl = document.getElementById('currentYear');
    if (yearEl) {
      yearEl.textContent = String(new Date().getFullYear());
    }

    const tamanhoInput = document.getElementById('tamanho');
    const unidadeSelect = document.getElementById('unidade');
    if (tamanhoInput) {
      tamanhoInput.addEventListener('input', updateReadoutAndPresets);
    }
    if (unidadeSelect) {
      unidadeSelect.addEventListener('change', updateReadoutAndPresets);
    }

    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (tamanhoInput && unidadeSelect) {
          tamanhoInput.value = btn.dataset.size || '5';
          unidadeSelect.value = btn.dataset.unit || 'MB';
          updateReadoutAndPresets();
        }
      });
    });

    const clearHistoryBtn = document.getElementById('clearHistoryBtn');
    if (clearHistoryBtn) {
      clearHistoryBtn.addEventListener('click', () => {
        sessionHistory.length = 0;
        renderHistory();
      });
    }

    updateReadoutAndPresets();
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    FILE_CONFIG,
    calculateTargetBytes,
    buildFileParts,
    sanitizeBaseName,
  };
}

