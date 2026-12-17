// Beheer: bevestigingen en de veldenbouwer.
(function () {
  document.querySelectorAll('form[data-confirm]').forEach(f => {
    f.addEventListener('submit', e => { if (!confirm(f.dataset.confirm)) e.preventDefault(); });
  });

  const form = document.getElementById('eventForm');
  if (!form) return;

  const list = document.getElementById('fieldList');
  const tpl = document.getElementById('fieldTpl');
  const out = document.getElementById('fieldsJson');
  const OPTION_TYPES = ['select', 'radio', 'checkboxes'];

  function newId() {
    return Math.random().toString(16).slice(2, 10);
  }

  function syncRow(row) {
    const type = row.querySelector('[data-k=type]').value;
    row.querySelector('.opts').hidden = !OPTION_TYPES.includes(type);
  }

  function addRow(f) {
    const row = tpl.content.firstElementChild.cloneNode(true);
    row.dataset.id = f.id || newId();
    row.querySelector('[data-k=label]').value = f.label || '';
    row.querySelector('[data-k=type]').value = f.type || 'text';
    row.querySelector('[data-k=required]').checked = !!f.required;
    row.querySelector('[data-k=help]').value = f.help || '';
    row.querySelector('[data-k=options]').value = (f.options || []).join('\n');
    row.querySelector('[data-k=type]').addEventListener('change', () => syncRow(row));
    row.addEventListener('click', e => {
      const act = e.target.dataset.act;
      if (act === 'remove' && confirm('Dit veld verwijderen? Antwoorden die al gegeven zijn worden dan niet meer getoond.')) row.remove();
      if (act === 'up' && row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
      if (act === 'down' && row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
      updateEmpty();
    });
    syncRow(row);
    list.appendChild(row);
    updateEmpty();
    return row;
  }

  function updateEmpty() {
    list.classList.toggle('empty', !list.children.length);
  }

  JSON.parse(document.getElementById('initialFields').textContent || '[]').forEach(addRow);
  updateEmpty();

  document.getElementById('addField').addEventListener('click', () => {
    addRow({}).querySelector('[data-k=label]').focus();
  });

  // Voorbeeld van het webadres
  const slug = form.querySelector('[name=slug]');
  const title = form.querySelector('[name=title]');
  const preview = document.getElementById('slugPreview');
  const slugify = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  function updatePreview() { preview.textContent = slugify(slug.value) || slugify(title.value) || 'mijn-evenement'; }
  slug.addEventListener('input', updatePreview);
  title.addEventListener('input', updatePreview);

  form.addEventListener('submit', () => {
    const fields = [...list.children].map(row => ({
      id: row.dataset.id,
      label: row.querySelector('[data-k=label]').value.trim(),
      type: row.querySelector('[data-k=type]').value,
      required: row.querySelector('[data-k=required]').checked,
      help: row.querySelector('[data-k=help]').value.trim(),
      options: row.querySelector('[data-k=options]').value.split('\n').map(s => s.trim()).filter(Boolean),
    }));
    out.value = JSON.stringify(fields);
  });
})();
