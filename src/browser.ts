type BrowserStation = import('./contracts.js').Station;
type BrowserDetails = import('./contracts.js').StationDetails;
type BrowserSize = import('./contracts.js').Size;

function requiredElement<T extends HTMLElement>(selector: string, parent: ParentNode = document): T {
  const element = parent.querySelector<T>(selector);
  if (!element) throw new Error('Missing Packstation element: ' + selector);
  return element;
}

const themeToggle = requiredElement<HTMLButtonElement>('.theme-toggle');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const weekObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.intersectionRatio < .18) continue;
      entry.target.classList.add('is-entering');
      weekObserver?.unobserve(entry.target);
    }
  }, { threshold: .18 }) : null;
  const applyTheme = () => {
    document.documentElement.dataset.theme = theme;
    themeToggle.textContent = theme === 'dark' ? t('Hellmodus', 'Light mode') : t('Dunkelmodus', 'Dark mode');
  };
  applyTheme();
  themeToggle.hidden = false;
  themeToggle.addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    if (document.startViewTransition && !reducedMotion.matches) {
      document.startViewTransition(applyTheme);
    } else {
      applyTheme();
    }
    try { localStorage.setItem(themeKey, theme); } catch {}
  });

  const form = requiredElement<HTMLFormElement>('.search-panel');
  window.addEventListener('pageshow', event => {
    if (event.persisted) window.location.reload();
  });
  const button = requiredElement<HTMLButtonElement>('.submit', form);
  const result = requiredElement<HTMLElement>('#result');
  const postal = requiredElement<HTMLInputElement>('#postal', form);
  const number = requiredElement<HTMLInputElement>('#station-number', form);
  const city = requiredElement<HTMLElement>('#city');
  const address = requiredElement<HTMLElement>('#station-address');
  const postalChoices = requiredElement<HTMLElement>('#postal-choices');
  const stationChoices = requiredElement<HTMLElement>('#station-choices');
  const searchStations = requiredElement<HTMLElement>('#search-stations');
  const favoriteList = requiredElement<HTMLElement>('#favorite-list');
  const checkFavorites = requiredElement<HTMLButtonElement>('#check-favorites');
  const favoritesStatus = requiredElement<HTMLElement>('#favorites-status');
  const favoritesResult = requiredElement<HTMLElement>('#favorites-result');
  const comparisonList = requiredElement<HTMLElement>('#comparison-list');
  const compareButton = requiredElement<HTMLButtonElement>('#compare-stations');
  const comparisonStatus = requiredElement<HTMLElement>('#comparison-status');
  const comparisonResult = requiredElement<HTMLElement>('#comparison-result');
  const feedback = requiredElement<HTMLElement>('#station-feedback');
  const favoritesScope = document.querySelector('main')?.dataset.favoritesScope;
  const favoriteStorage = favoritesScope ? 'packstation-favorites:' + favoritesScope : 'packstation-favorites';
  const cityPattern = /^[\p{L}][\p{L}\p{M} .’'()-]{1,63}$/u;
  const sizes = ['S', 'M', 'L', 'XL'] satisfies BrowserSize[];
  const comparison = new Set<string>();
  let favorites = new Map<string, string>();
  let checkingFavorites = false;
  let currentStation: string | undefined;
  let refreshButton: HTMLButtonElement | undefined;
  let favoriteButton: HTMLButtonElement | undefined;
  let compareToggle: HTMLButtonElement | undefined;
  let comparing = false;
  let prefixSearch: AbortController | undefined;
  let prefixTimer: number | undefined;
  let mapLoading: AbortController | undefined;
  let submitting = false;

  try {
    const saved = JSON.parse(localStorage.getItem(favoriteStorage) ?? "null");
    if (Array.isArray(saved)) {
      for (const entry of saved) {
        const key = typeof entry === 'string' ? entry : entry?.key;
        if (typeof key !== 'string' || !/^[0-9]{5}\/[0-9]{3}$/.test(key)) continue;
        const name = typeof entry?.name === 'string' ? entry.name.trim().slice(0, 40) : '';
        favorites.set(key, name);
      }
    }
  } catch {
    // The station search remains available when browser storage is blocked.
  }

  function stationLabel(key: string) {
    const [plz, nummer] = key.split('/');
    return `Packstation ${nummer} · ${plz}`;
  }

  function favoriteLabel(key: string) {
    const name = favorites.get(key);
    return name ? `${name} · ${stationLabel(key)}` : stationLabel(key);
  }

  function action(parent: HTMLElement, label: string, onClick: () => void) {
    const control = append(parent, 'button', label);
    control.type = 'button';
    control.addEventListener('click', onClick);
    return control;
  }

  function toggleFavorite(key: string) {
    const updated = new Map(favorites);
    const removed = updated.delete(key);
    if (!removed) updated.set(key, '');
    if (saveFavorites(updated)) feedback.textContent = removed ? t('Favorit entfernt.', 'Favorite removed.') : t('Favorit gespeichert.', 'Favorite saved.');
  }

  function renameFavorite(key: string) {
    const name = window.prompt(t(`Name für ${stationLabel(key)} (leer lassen, um den Namen zu entfernen)`,
      `Name for ${stationLabel(key)} (leave blank to remove the name)`), favorites.get(key));
    if (name === null) return;
    const updated = new Map(favorites);
    updated.set(key, name.trim().slice(0, 40));
    if (saveFavorites(updated)) feedback.textContent = t('Favoritenname gespeichert.', 'Favorite name saved.');
  }

  function saveFavorites(updated: Map<string, string>) {
    try {
      const values = Array.from(updated, ([key, name]) => name ? { key, name } : key);
      localStorage.setItem(favoriteStorage, JSON.stringify(values));
    } catch {
      feedback.textContent = t('Der Browser konnte die Favoriten nicht speichern.', 'Your browser couldn\'t save the favorites.');
      return false;
    }
    favorites = updated;
    favoritesResult.replaceChildren();
    favoritesResult.removeAttribute('tabindex');
    if (!checkingFavorites) favoritesStatus.textContent = '';
    renderStationLists();
    return true;
  }

  function toggleComparison(key: string) {
    if (comparing) return;
    if (comparison.has(key)) comparison.delete(key);
    else if (comparison.size < 3) comparison.add(key);
    comparisonResult.replaceChildren();
    comparisonResult.removeAttribute('tabindex');
    renderStationLists();
  }

  function comparisonAction(parent: HTMLElement, key: string) {
    const selected = comparison.has(key);
    const label = selected ? t('Aus Vergleich entfernen', 'Remove from comparison') : t('Zum Vergleich hinzufügen', 'Add to comparison');
    const control = action(parent, label, () => toggleComparison(key));
    control.setAttribute('aria-label', `${label}: ${stationLabel(key)}`);
    control.disabled = comparing || (!selected && comparison.size === 3);
    return control;
  }

  function renderStationLists() {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
    const activeList = active.closest('.station-list');
    const activeRow = activeList && active.closest('li');
    const rowIndex = activeRow && [...activeList.children].indexOf(activeRow);
    const actionIndex = activeRow && [...activeRow.querySelectorAll('button')].indexOf(active as HTMLButtonElement);
    favoriteList.closest('section')!.hidden = favorites.size === 0;
    favoriteList.replaceChildren();
    for (const key of favorites.keys()) {
      const item = append(favoriteList, 'li', '');
      action(item, favoriteLabel(key), () => loadStation(key)).disabled = submitting;
      comparisonAction(item, key);
      action(item, t('Name ändern', 'Rename'), () => renameFavorite(key))
        .setAttribute('aria-label', t(`Name ändern: ${favoriteLabel(key)}`, `Rename: ${favoriteLabel(key)}`));
      action(item, t('Entfernen', 'Remove'), () => toggleFavorite(key))
        .setAttribute('aria-label', t(`Favorit entfernen: ${favoriteLabel(key)}`, `Remove favorite: ${favoriteLabel(key)}`));
    }
    comparisonList.closest('section')!.hidden = comparison.size === 0;
    comparisonList.replaceChildren();
    for (const key of comparison) {
      const item = append(comparisonList, 'li', '');
      append(item, 'span', stationLabel(key));
      comparisonAction(item, key);
    }
    compareButton.setAttribute('aria-disabled', String(comparing || checkingFavorites || comparison.size < 2));
    checkFavorites.setAttribute('aria-disabled', String(comparing || checkingFavorites));
    checkFavorites.textContent = favorites.size > 10 ? t('Erste 10 Favoriten prüfen', 'Check first 10 favorites') : t('Favoriten prüfen', 'Check favorites');
    comparisonStatus.textContent = comparing ? t('DHL-Daten werden abgefragt …', 'Fetching DHL data …')
      : comparison.size < 2 ? t('Füge eine zweite Station hinzu.', 'Add a second station.') : t(`${comparison.size} von maximal 3 Stationen ausgewählt.`, `${comparison.size} of up to 3 stations selected.`);
    if (currentStation) {
      favoriteButton!.textContent = favorites.has(currentStation) ? t('Favorit entfernen', 'Remove favorite') : t('Als Favorit speichern', 'Save as favorite');
      const selected = comparison.has(currentStation);
      compareToggle!.textContent = selected ? t('Aus Vergleich entfernen', 'Remove from comparison') : t('Zum Vergleich hinzufügen', 'Add to comparison');
      compareToggle!.disabled = comparing || (!selected && comparison.size === 3);
    }
    if (activeList && typeof rowIndex === 'number' && typeof actionIndex === 'number') {
      const nextRow = activeList.children[Math.min(rowIndex, activeList.children.length - 1)];
      const nextAction = nextRow?.querySelectorAll('button')[actionIndex];
      const fallback = nextRow ? activeList.previousElementSibling as HTMLElement | null
        : result.querySelector('h2') || postal;
      (nextAction && !nextAction.disabled ? nextAction : fallback)?.focus();
    }
  }

  async function readJsonResponse<T>(response: Response, errorMessage: string): Promise<T> {
    if (response.status === 401) {
      window.location.reload();
      throw new Error(t('Bitte melde dich erneut an.', 'Please sign in again.'));
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || data === null) throw new Error(data?.error || errorMessage);
    return data;
  }

  async function readStation(key: string) {
    const [plz, nummer] = key.split('/');
    const response = await fetch('./api/packstation?' + new URLSearchParams({ plz, nummer }));
    return readJsonResponse<BrowserDetails>(response, t('Die Abfrage ist fehlgeschlagen. Versuch es erneut.', 'The request failed. Try again.'));
  }

  async function withLoading<T>(status: HTMLElement, action: () => Promise<T>, signal?: AbortSignal) {
    let loadingText: Text | undefined;
    const timer = setTimeout(() => {
      status.setAttribute('data-loading', '');
      if (!status.textContent) {
        loadingText = document.createTextNode(t('Wird geladen …', 'Loading …'));
        status.append(loadingText);
      }
    }, 300);
    const stop = () => {
      clearTimeout(timer);
      status.removeAttribute('data-loading');
      loadingText?.remove();
    };
    signal?.addEventListener('abort', stop, { once: true });
    try {
      return await action();
    } finally {
      if (!signal?.aborted) stop();
      signal?.removeEventListener('abort', stop);
    }
  }

  compareButton.addEventListener('click', async () => {
    if (comparing || checkingFavorites || comparison.size < 2) return;
    comparing = true;
    renderStationLists();
    const selected = [...comparison];
    const replies = await withLoading(comparisonStatus, () => Promise.allSettled(selected.map(readStation)));
    comparing = false;
    renderStationLists();
    const failed = renderAvailabilityTable(comparisonResult, selected, replies, stationLabel);
    comparisonStatus.textContent = failed === replies.length ? t('Der Vergleich ist fehlgeschlagen. Versuch es erneut.', 'The comparison failed. Try again.')
      : failed ? t('Vergleich mit fehlenden Abfragen aktualisiert.', 'Comparison updated. Some requests failed.') : t('Vergleich aktualisiert.', 'Comparison updated.');
  });

  checkFavorites.addEventListener('click', async () => {
    if (comparing || checkingFavorites || !favorites.size) return;
    checkingFavorites = true;
    renderStationLists();
    favoritesStatus.textContent = t('Die Verfügbarkeit der Favoriten wird abgefragt …', 'Checking favorite stations …');
    const checkedFavorites = favorites;
    const selected = [...favorites.keys()].slice(0, 10);
    const replies: PromiseSettledResult<BrowserDetails>[] = [];
    await withLoading(favoritesStatus, async () => {
      for (const key of selected) {
        if (checkedFavorites !== favorites) break;
        const [reply] = await Promise.allSettled([readStation(key)]);
        replies.push(reply);
        favoritesStatus.textContent = t(`${replies.length} von ${selected.length} Favoriten abgefragt …`, `Checked ${replies.length} of ${selected.length} favorites …`);
      }
    });
    checkingFavorites = false;
    renderStationLists();
    if (checkedFavorites !== favorites) {
      favoritesStatus.textContent = t('Favoriten wurden geändert. Starte die Prüfung erneut.', 'Favorites changed. Start the check again.');
      return;
    }
    const failed = renderAvailabilityTable(favoritesResult, selected, replies, favoriteLabel);
    favoritesStatus.textContent = failed === replies.length ? t('Die Favoritenprüfung ist fehlgeschlagen. Versuch es erneut.', 'The favorites check failed. Try again.')
      : failed ? t('Favoriten geprüft. Einzelne Abfragen sind fehlgeschlagen.', 'Favorites checked. Some requests failed.') : t('Favoriten geprüft.', 'Favorites checked.');
  });

  function renderAvailabilityTable(container: HTMLElement, selected: string[], replies: PromiseSettledResult<BrowserDetails>[], label: (key: string) => string) {
    container.replaceChildren();
    container.removeAttribute('tabindex');
    const failed = replies.filter(reply => reply.status === 'rejected' || reply.value?.liveError).length;
    if (failed === replies.length) return failed;
    const table = append(container, 'table', '');
    table.className = 'comparison-table';
    table.setAttribute('aria-label', t('Freie Fächer nach Station und Größe', 'Free compartments by station and size'));
    container.tabIndex = 0;
    const heading = table.createTHead().insertRow();
    append(heading, 'th', t('Größe', 'Size')).scope = 'col';
    for (const key of selected) append(heading, 'th', label(key)).scope = 'col';
    const body = table.createTBody();
    for (const size of sizes) {
      const row = body.insertRow();
      append(row, 'th', size).scope = 'row';
      for (const reply of replies) {
        const count = reply.status === 'fulfilled' ? reply.value.live?.counts?.[size] : undefined;
        append(row, 'td', count ?? t('Keine Angabe', 'Not reported'));
      }
    }
    replies.forEach((reply, index) => {
      const data = reply.status === 'fulfilled' ? reply.value : undefined;
      if (reply.status === 'rejected' || data?.liveError) {
        append(container, 'p', t(`${label(selected[index])}: Abfrage fehlgeschlagen.`, `${label(selected[index])}: Request failed.`)).className = 'hint';
        return;
      }
      if (data?.live) {
        const note = append(container, 'p', label(selected[index]) + ' · ');
        note.className = 'hint';
        appendReportTime(note, data.live.timestamp);
      }
    });
    return failed;
  }

  renderStationLists();

  function addChoice(container: HTMLElement, input: HTMLInputElement, value: string, label: string, onSelect: () => void) {
    const choice = append(container, 'button', label);
    choice.type = 'button';
    choice.onclick = () => {
      input.value = value;
      input.focus();
      onSelect();
    };
  }

  // Touch browsers can blur the input before dispatching a tap to a suggestion.
  function updateActiveChoices(event: Event) {
    for (const input of [postal, number]) {
      const field = input.parentElement!;
      field.toggleAttribute('data-choices-active', field.contains(event.target instanceof Node ? event.target : null));
    }
  }
  document.addEventListener('focusin', updateActiveChoices);
  document.addEventListener('pointerdown', updateActiveChoices);

  for (const [input, choices] of [[postal, postalChoices], [number, stationChoices]] as const) {
    input.parentElement!.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (input === postal) {
          postalChoicesDismissed = true;
          if (/^[0-9]{1,4}$/.test(postal.value.trim())) {
            clearTimeout(prefixTimer);
            prefixSearch?.abort();
          }
        }
        if (input === number) stationChoicesDismissed = true;
        choices.replaceChildren();
        input.focus();
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const options = [...choices.querySelectorAll('button')];
        if (!options.length) return;
        event.preventDefault();
        const index = event.target instanceof HTMLButtonElement ? options.indexOf(event.target) : -1;
        if (event.key === 'ArrowDown') options[Math.min(index + 1, options.length - 1)].focus();
        else if (index > 0) options[index - 1].focus();
        else if (index === 0) input.focus();
        else options.at(-1)?.focus();
      }
    });
  }

  let postalChoicesDismissed = false;
  let stationChoicesDismissed = false;
  let stations: BrowserStation[] = [];

  function searchLocation(showChoices = true, submitCity = false) {
    clearTimeout(prefixTimer);
    prefixSearch?.abort();
    postalChoices.replaceChildren();
    postalChoicesDismissed = !showChoices;
    stationChoices.replaceChildren();
    searchStations.replaceChildren();
    searchStations.hidden = true;
    stations = [];
    stationChoicesDismissed = false;
    number.value = '';
    number.disabled = true;
    button.disabled = true;
    city.textContent = '';
    address.textContent = t('Bitte zuerst den Ort oder die Postleitzahl eingeben.', 'Enter the city or postal code first.');
    const prefix = postal.value.trim();
    const postalQuery = /^[0-9]{1,5}$/.test(prefix);
    const cityQuery = cityPattern.test(prefix);
    button.textContent = cityQuery ? t('Ort suchen', 'Search city') : t('Kapazität abfragen', 'Check availability');
    if (cityQuery && !submitCity) {
      button.disabled = submitting;
      address.textContent = '';
    }
    if (!postalQuery && !cityQuery) return;
    const search = prefixSearch = new AbortController();
    prefixTimer = setTimeout(() => withLoading(city, async () => {
      if (cityQuery) {
        if (!submitCity) {
          if (postalChoicesDismissed) return;
          try {
            const response = await fetch('./api/orte?' + new URLSearchParams({ prefix }), { signal: search.signal });
            const matches = await readJsonResponse<string[]>(response, t('Ortsvorschläge konnten nicht geladen werden.', 'Couldn\'t load city suggestions.'));
            if (search.signal.aborted || postalChoicesDismissed) return;
            for (const place of matches) {
              if (typeof place === 'string') {
                addChoice(postalChoices, postal, place, place, () => searchLocation(false, true));
              }
            }
          } catch {
            // The complete place name can still be submitted.
          }
          return;
        }
        city.textContent = t('Packstationen werden gesucht …', 'Searching for Packstations …');
        address.textContent = t('Wähle eine Station aus der Liste.', 'Choose a station from the list.');
        try {
          const response = await fetch('./api/orte?' + new URLSearchParams({ ort: prefix }), { signal: search.signal });
          const matches = await readJsonResponse<BrowserStation[]>(response, t('Die Ortssuche ist gerade nicht erreichbar.', 'City search is currently unavailable.'));
          if (search.signal.aborted) return;
          showSearchStations(matches);
          city.textContent = matches.length === 0
            ? t('Keine Packstation gefunden. Prüfe den Ortsnamen oder suche nach der Postleitzahl.', 'No Packstations found. Check the city name or search by postal code.')
            : matches.length === 1 ? t('1 Packstation gefunden.', '1 Packstation found.')
              : t(`${matches.length} Packstationen gefunden.`, `${matches.length} Packstations found.`);
          if (!matches.length) address.textContent = '';
        } catch {
          if (search.signal.aborted) return;
          city.textContent = t('Ortssuche gerade nicht erreichbar. Suche nach der Postleitzahl.', 'City search is currently unavailable. Search by postal code.');
          address.textContent = '';
        } finally {
          if (!search.signal.aborted) button.disabled = submitting;
        }
        return;
      }
      try {
        if (prefix.length === 5) city.textContent = t('Postleitzahl wird geprüft …', 'Checking postal code …');
        const response = await fetch('./api/plz?prefix=' + prefix, { signal: search.signal });
        if (response.status === 401) {
          window.location.reload();
          return;
        }
        if (!response.ok) throw new Error(t('PLZ-Suche nicht erreichbar.', 'Postal code search is unavailable.'));
        const matches = await readJsonResponse<[string, string][]>(response, t('PLZ-Suche nicht erreichbar.', 'Postal code search is unavailable.'));
        if (search.signal.aborted) return;
        if (!matches.length) {
          city.textContent = t('Keine passende Gemeinde gefunden.', 'No matching municipality found.');
          return;
        }
        if (!postalChoicesDismissed) {
          for (const [code, place] of matches) {
            addChoice(postalChoices, postal, code, code + ' · ' + place, () => searchLocation(false));
          }
        }
        if (prefix.length < 5) return;
        city.textContent = [...new Set(matches.map(([, place]) => place))].join(' / ');
        number.disabled = false;
        button.disabled = submitting;
        address.textContent = '';
      } catch {
        if (search.signal.aborted) return;
        city.textContent = prefix.length === 5
          ? t('PLZ-Suche gerade nicht erreichbar. Du kannst die Packstationsnummer eingeben.', 'Postal code search is currently unavailable. You can enter the Packstation number.')
          : t('PLZ-Suche gerade nicht erreichbar. Gib die vollständige Postleitzahl ein.', 'Postal code search is currently unavailable. Enter the full postal code.');
        if (prefix.length === 5) {
          number.disabled = false;
          button.disabled = submitting;
          address.textContent = '';
        }
        return;
      }
      try {
        const response = await fetch('./api/standorte?' + new URLSearchParams({ plz: prefix }), { signal: search.signal });
        if (response.status === 401) {
          window.location.reload();
          return;
        }
        if (response.status === 404) return;
        const matches = await readJsonResponse<BrowserStation[]>(response, t('Stationsvorschläge konnten nicht geladen werden.', 'Couldn\'t load station suggestions.'));
        if (search.signal.aborted) return;
        stations = matches;
        showSearchStations(matches, prefix);
        showStationAddress();
      } catch (error) {
        if (!search.signal.aborted && !number.value) address.textContent = error instanceof Error ? error.message : String(error);
      }
    }, search.signal), submitCity ? 0 : 250);
  }

  function showSearchStations(matches: BrowserStation[], plz = "") {
    searchStations.replaceChildren();
    searchStations.hidden = !matches.length;
    for (const station of matches) {
      const code = station.postalCode || plz;
      const key = `${code}/${station.number}`;
      if (!/^[0-9]{5}\/[0-9]{3}$/.test(key)) continue;
      const item = append(searchStations, 'li', '');
      const control = action(item, `${stationLabel(key)} · ${station.address}`, () => {
        if (submitting) return;
        postal.value = code;
        button.textContent = t('Kapazität abfragen', 'Check availability');
        number.value = station.number;
        number.disabled = false;
        postalChoices.replaceChildren();
        stationChoices.replaceChildren();
        stationChoicesDismissed = true;
        city.textContent = station.city || '';
        address.textContent = station.address;
        loadStation(key, control);
      });
      control.dataset.station = key;
      control.setAttribute('aria-pressed', String(currentStation === key));
    }
    searchStations.hidden = !searchStations.children.length;
  }

  function showStationAddress() {
    address.textContent = '';
    stationChoices.replaceChildren();
    if (!stationChoicesDismissed && /^[0-9]{1,3}$/.test(number.value)) {
      for (const station of stations.filter(item => item.number.startsWith(number.value))) {
        addChoice(stationChoices, number, station.number, station.number + ' · ' + station.address, () => {
          stationChoicesDismissed = true;
          showStationAddress();
        });
      }
    }
    if (!/^[0-9]{5}$/.test(postal.value.trim()) || !number.validity.valid) return;
    const match = stations.find(station => station.number === number.value);
    if (match) address.textContent = match.address;
  }

  postal.addEventListener('input', () => searchLocation());
  number.addEventListener('input', () => {
    stationChoicesDismissed = false;
    showStationAddress();
  });

  function append<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, value: string | number | boolean): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    element.textContent = String(value);
    parent.append(element);
    return element;
  }

  const locale = t('de-DE', 'en-GB');
  const reportAge = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
  const reportDate = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin',
  });

  function updateReportTime(time: HTMLTimeElement) {
    const date = new Date(time.dateTime);
    const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
    let label = t('DHL-Meldezeit', 'DHL report time');
    if (minutes >= 0) {
      if (minutes === 0) label = t('Gerade gemeldet', 'Reported just now');
      else {
        const age = minutes < 60 ? reportAge.format(-minutes, 'minute')
          : minutes < 1440 ? reportAge.format(-Math.floor(minutes / 60), 'hour')
          : reportAge.format(-Math.floor(minutes / 1440), 'day');
        label = t(`${age} gemeldet`, `Reported ${age}`);
      }
    }
    time.textContent = label.charAt(0).toUpperCase() + label.slice(1) + ' · ' + reportDate.format(date);
  }

  function appendReportTime(parent: HTMLElement, timestamp: string | null) {
    const date = new Date(timestamp || NaN);
    if (!Number.isFinite(date.getTime())) {
      parent.append(t('Meldezeit unbekannt', 'Report time unknown'));
      return;
    }
    const time = append(parent, 'time', '');
    time.className = 'report-time';
    time.dateTime = date.toISOString();
    updateReportTime(time);
  }

  setInterval(() => document.querySelectorAll<HTMLTimeElement>('.report-time').forEach(updateReportTime), 60000);

  const labels = {
    monday: t('Montag', 'Monday'), tuesday: t('Dienstag', 'Tuesday'), wednesday: t('Mittwoch', 'Wednesday'),
    thursday: t('Donnerstag', 'Thursday'), friday: t('Freitag', 'Friday'), saturday: t('Samstag', 'Saturday'),
    sunday: t('Sonntag', 'Sunday'),
  };
  const occupancy = { 'very-low': t('Sehr hoch', 'Very high'), low: t('Hoch', 'High'), high: t('Niedrig', 'Low') };

  function capacityRows(value: unknown) {
    const rows: [string, string | number | boolean][] = [];
    let remaining = 128;
    function collect(item: unknown, label: string, depth: number) {
      if (remaining <= 0) return;
      remaining--;
      if (item == null || item === '') return;
      if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
        rows.push([label, typeof item === 'string' ? item.slice(0, 160) : item]);
        return;
      }
      if (depth >= 6 || typeof item !== 'object') return;
      for (const key in item) {
        if (remaining <= 0) break;
        if (!Object.hasOwn(item, key)) continue;
        const name = key.slice(0, 80);
        const day = name.toLowerCase();
        const itemLabel = Object.hasOwn(labels, day) ? labels[day as keyof typeof labels] : name;
        collect((item as Record<string, unknown>)[key], Array.isArray(item) ? `${label} ${Number(key) + 1}` : itemLabel, depth + 1);
      }
    }
    collect(value, t('Kapazität', 'Capacity'), 0);
    return rows;
  }

  function renderStationDetails(details: HTMLElement, data: BrowserDetails) {
    append(details, 'h3', t('Freie Fächer nach Größe', 'Free compartments by size'));
    if (data.live) {
      const counts = append(details, 'dl', '');
      counts.className = 'compartments';
      for (const size of sizes) {
        const compartment = append(counts, 'div', '');
        compartment.className = 'compartment';
        const count = data.live.counts?.[size];
        compartment.classList.toggle('available', count !== undefined && count > 0);
        append(compartment, 'dt', size);
        const value = append(compartment, 'dd', count ?? t('Keine Angabe', 'Not reported'));
        value.classList.toggle('unavailable', count == null);
      }
      const note = append(details, 'p', '');
      note.className = 'result-note';
      appendReportTime(note, data.live.timestamp);
    } else {
      append(details, 'p', data.liveError ? t('Die Fächerzahlen konnten gerade nicht abgerufen werden.', 'Couldn\'t retrieve current compartment counts.') : t('DHL meldet für diese Station keine Fächerzahlen.', 'DHL doesn\'t report compartment counts for this station.'));
    }
    const rows = capacityRows(data.capacity);
    const week = Array.isArray(data.weekly) ? data.weekly.slice(0, 14) : [];
    if (!rows.length && !week.length) {
      append(details, 'p', t('Für diese Station liegt keine typische Auslastung vor.', 'Typical occupancy is unavailable for this station.'));
    }
    if (rows.length) {
      append(details, 'h3', t('Verfügbare Kapazität laut DHL', 'Available capacity reported by DHL'));
      const list = append(details, 'dl', '');
      for (const [label, value] of rows) {
        append(list, 'dt', label);
        append(list, 'dd', value);
      }
    }
    if (week.length) {
      append(details, 'h3', t('Typische Auslastung nach Wochentag', 'Typical occupancy by day'));
      const scale = append(details, 'div', '');
      scale.className = 'week-scale';
      scale.setAttribute('aria-hidden', 'true');
      for (const level of ['high', 'low', 'very-low'] as const) append(scale, 'span', occupancy[level]);
      const chart = append(details, 'div', '');
      chart.className = 'week-scroll';
      chart.tabIndex = 0;
      chart.setAttribute('role', 'region');
      chart.setAttribute('aria-label', t('Wochenauslastung von Montag bis Sonntag', 'Weekly occupancy from Monday to Sunday'));
      const list = append(chart, 'ul', '');
      list.className = 'week';
      const days = Object.keys(labels) as Array<keyof typeof labels>;
      const levels = new Map<string, keyof typeof occupancy>();
      week.forEach((entry, index) => {
        const day = typeof entry?.dayOfWeek === 'string' ? entry.dayOfWeek.slice(-64).split('/').pop().toLowerCase() : '';
        const key = Object.hasOwn(labels, day) ? day : week.length === 7 ? days[index] : '';
        const level = entry?.capacity;
        if (key && typeof level === 'string' && Object.hasOwn(occupancy, level)) levels.set(key, level as keyof typeof occupancy);
      });
      for (const day of days) {
        const level = levels.get(day);
        const row = append(list, 'li', '');
        append(row, 'span', labels[day]);
        const track = append(row, 'span', '');
        track.className = 'track';
        track.setAttribute('aria-hidden', 'true');
        const bar = append(track, 'span', '');
        bar.style.setProperty('--day-delay', (list.children.length - 1) * 15 + 'ms');
        bar.className = 'bar';
        bar.dataset.level = level ?? '';
        append(row, 'span', level ? occupancy[level] : t('Unbekannt', 'Unknown'));
      }
      if (!reducedMotion.matches) weekObserver?.observe(list);
      append(details, 'p', t('Die aktuelle Belegung kann von den Wochentagswerten abweichen.', 'Current occupancy may differ from these typical values.')).className = 'result-note';
    }
    append(details, 'h3', t('Standort auf der Karte', 'Station on the map'));
    const { latitude, longitude } = data.coordinates ?? {};
    if (typeof latitude === "number" && typeof longitude === "number" && Number.isFinite(latitude) && Number.isFinite(longitude)) {
      const query = new URLSearchParams({
        bbox: [longitude - .004, latitude - .002, longitude + .004, latitude + .002].join(','),
        layer: 'mapnik',
        marker: [latitude, longitude].join(','),
      });
      const loadMap = append(details, 'button', t('Karte von OpenStreetMap laden', 'Load map from OpenStreetMap'));
      loadMap.type = 'button';
      loadMap.addEventListener('click', () => {
        loadMap.disabled = true;
        const mapStatus = append(details, 'p', '');
        mapStatus.className = 'hint map-loading';
        mapStatus.setAttribute('role', 'status');
        const map = append(details, 'iframe', '');
        map.className = 'station-map';
        map.title = t('Standort auf OpenStreetMap', 'Station on OpenStreetMap');
        map.referrerPolicy = 'no-referrer';
        map.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        const { signal } = mapLoading = new AbortController();
        withLoading(mapStatus, () => new Promise<void>(resolve => {
          const done = () => {
            clearTimeout(timeout);
            map.removeEventListener('load', done);
            signal.removeEventListener('abort', done);
            resolve();
          };
          const timeout = setTimeout(done, 10000);
          map.addEventListener('load', done, { once: true });
          signal.addEventListener('abort', done, { once: true });
          map.src = 'https://www.openstreetmap.org/export/embed.html?' + query;
        }), signal);
      }, { once: true });
    } else {
      append(details, 'p', t('DHL meldet für diese Station keine Kartenkoordinaten.', 'DHL doesn\'t report map coordinates for this station.'));
    }
  }

  async function loadStation(key: string, searchControl?: Element | null) {
    if (submitting) return;
    submitting = true;
    form.setAttribute('aria-busy', 'true');
    button.disabled = true;
    refreshButton?.setAttribute('aria-disabled', 'true');
    renderStationLists();
    feedback.textContent = t(`${stationLabel(key)} wird abgefragt …`, `Checking ${stationLabel(key)} …`);
    try {
      const data = await withLoading(feedback, () => readStation(key));
      mapLoading?.abort();
      const previousWeek = result.querySelector('.week');
      if (previousWeek) weekObserver?.unobserve(previousWeek);
      if (currentStation !== key) {
        result.replaceChildren();
        const heading = append(result, 'h2', stationLabel(key));
        heading.tabIndex = -1;
        append(result, 'p', '').className = 'station-location';
        const toolbar = append(result, 'div', '');
        toolbar.className = 'station-actions';
        refreshButton = action(toolbar, t('Verfügbarkeit aktualisieren', 'Refresh availability'), () => loadStation(key));
        favoriteButton = action(toolbar, '', () => toggleFavorite(key));
        compareToggle = action(toolbar, '', () => toggleComparison(key));
        append(result, 'p', '').className = 'hint station-update';
        append(result, 'div', '').className = 'station-details';
        currentStation = key;
      }
      for (const control of searchStations.querySelectorAll<HTMLButtonElement>('button[data-station]')) {
        control.setAttribute('aria-pressed', String(control.dataset.station === key));
      }
      requiredElement('.station-location', result).textContent = data.address;
      requiredElement('.station-update', result).textContent = '';
      const details = requiredElement('.station-details', result);
      details.replaceChildren();
      if (data.address?.trim()) {
        const route = append(details, 'div', '');
        route.className = 'station-route';
        append(route, 'span', t('Route öffnen', 'Get directions'));
        const appleQuery = new URLSearchParams({ daddr: data.address });
        const googleQuery = new URLSearchParams({ api: '1', destination: data.address });
        for (const [name, url] of [
          [t('Apple Karten', 'Apple Maps'), 'https://maps.apple.com/?' + appleQuery],
          ['Google Maps', 'https://www.google.com/maps/dir/?' + googleQuery],
        ]) {
          const link = append(route, 'a', name);
          link.href = url;
          link.target = '_blank';
          link.rel = 'noreferrer';
          link.className = 'route-link';
          link.setAttribute('aria-label', t(`${name} öffnen (neuer Tab)`, `Open ${name} (new tab)`));
        }
      }
      renderStationDetails(details, data);
      if (searchControl && (document.activeElement === searchControl || document.activeElement === document.body)) {
        result.querySelector('h2')?.focus();
      }
      feedback.textContent = data.liveError
        ? t(`${stationLabel(key)}: Die Fächerzahlen konnten gerade nicht abgerufen werden.`, `${stationLabel(key)}: Couldn't retrieve current compartment counts.`)
        : t(`${stationLabel(key)}: Verfügbarkeit aktualisiert.`, `${stationLabel(key)}: Availability updated.`);
    } catch (error) {
      const message = error instanceof TypeError
        ? t('Die Abfrage ist fehlgeschlagen. Versuch es erneut.', 'The request failed. Try again.') : error instanceof Error ? error.message : String(error);
      feedback.textContent = `${stationLabel(key)}: ${message}`;
      if (currentStation) {
        const previous = requiredElement('.station-update', result);
        previous.textContent = currentStation === key
          ? t('Aktualisierung fehlgeschlagen. Die angezeigten Werte sind veraltet.', 'Refresh failed. The displayed values are out of date.')
          : t(`Die Abfrage für ${stationLabel(key)} ist fehlgeschlagen. Du siehst weiterhin ${stationLabel(currentStation)} mit den zuletzt geladenen Werten.`, `The request for ${stationLabel(key)} failed. The last values for ${stationLabel(currentStation)} are still displayed.`);
      }
    } finally {
      submitting = false;
      form.removeAttribute('aria-busy');
      button.disabled = number.disabled && !cityPattern.test(postal.value.trim());
      refreshButton?.removeAttribute('aria-disabled');
      renderStationLists();
    }
  }

  form.addEventListener('invalid', event => {
    const input = event.target;
    event.preventDefault();
    if (input === postal) {
      city.textContent = t('Gib einen Ort oder eine Postleitzahl ein.', 'Enter a city or postal code.');
    } else if (input === number) {
      address.textContent = t('Gib eine dreistellige Packstationsnummer ein.', 'Enter a three-digit Packstation number.');
    }
    if (input instanceof HTMLElement) input.focus();
  }, true);

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (button.disabled) return;
    const location = postal.value.trim();
    if (cityPattern.test(location)) {
      searchLocation(false, true);
    } else if (!number.disabled && /^[0-9]{5}$/.test(location)) {
      loadStation(`${location}/${number.value}`, document.activeElement);
    }
  });
