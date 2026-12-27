// HDB's whole-flat and bedroom eligibility pages, checked 27 December 2026.
// https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/eligibility
// https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-bedrooms/eligibility
// The end of the tenancy determines the limit for the entire rental period.
export function rentalLimit({ rental, size, end, staying }) {
  if (!['flat', 'rooms'].includes(rental)) return ['Choose what you will rent out.'];
  if (!['small', 'three', 'large'].includes(size)) return ['Choose the flat size.'];
  if (rental === 'rooms' && size === 'small') {
    return ['No separate bedroom rentals', 'HDB does not allow bedroom rentals in 1-room or 2-room flats.'];
  }
  if (size === 'large' && !['through', 'later'].includes(end)) {
    return ['Choose when the lease ends.', 'The end date sets the limit for the entire lease.'];
  }
  const limit = size === 'small' ? 4 : size === 'large' && end === 'through' ? 8 : 6;
  if (rental === 'flat') {
    return [
      `Usual limit of ${limit} tenants`,
      'This limit does not apply if every tenant belongs to the same family unit.',
      'Only Singapore Citizen owners who have met the Minimum Occupation Period can apply. You cannot rent out a whole Plus or Prime flat.',
    ];
  }

  const bedrooms = size === 'three' ? 'one bedroom' : 'up to two bedrooms';
  const rule = `Owners and authorised occupiers must live in the flat. You can apply to rent out ${bedrooms} built by HDB. The limit applies even if all tenants are family.`;
  if (staying !== '9+' && !/^[1-8]$/.test(staying)) {
    return [`${limit} people in total`, 'Choose how many will stay to check how many more people fit the limit.', rule];
  }
  if (staying === '9+' || Number(staying) > limit) {
    return [`Above the ${limit}-person limit`, 'Check your arrangements with HDB before adding tenants.', rule];
  }
  const remaining = limit - Number(staying);
  return [
    remaining === 0 ? 'No places left under the limit' : `${remaining} more ${remaining === 1 ? 'person fits' : 'people fit'} the limit`,
    `${limit} people in total − ${staying} staying = ${remaining} ${remaining === 1 ? 'place' : 'places'} left.`,
    rule,
  ];
}

function mount(tool) {
  const period = tool.querySelector('#rent-period');
  const residents = tool.querySelector('#rent-residents');
  const count = tool.querySelector('#rent-staying');
  const answer = tool.querySelector('[role="status"]');
  const selected = name => tool.querySelector(`input[name="${name}"]:checked`)?.value;

  function update() {
    const rental = selected('rental');
    const size = selected('size');
    period.disabled = period.hidden = size !== 'large';
    if (period.hidden) period.querySelectorAll('input').forEach(input => { input.checked = false; });
    count.disabled = residents.hidden = rental !== 'rooms' || !['three', 'large'].includes(size);
    if (residents.hidden) count.value = '';
    const lines = rentalLimit({ rental, size, end: selected('end'), staying: count.value });
    answer.replaceChildren(...lines.map((text, i) => {
      const node = document.createElement(i === 0 ? 'strong' : 'p');
      node.textContent = text;
      return node;
    }));
  }

  tool.addEventListener('change', update);
  tool.querySelector('button').addEventListener('click', () => {
    tool.querySelectorAll('input').forEach(input => { input.checked = false; });
    update();
    tool.querySelector('input').focus({ preventScroll: true });
    tool.scrollIntoView({ block: 'start' });
  });
  update();
  tool.hidden = false;
}

if (typeof document !== 'undefined') {
  const tool = document.getElementById('rent-count');
  if (tool) mount(tool);
}
