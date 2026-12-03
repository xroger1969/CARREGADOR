"use strict";

const byId = id => document.getElementById(id);
const currency = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const kilometres = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 0 });
const fuelPrice = new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

const fuels = {
  petrol: { label: "Gasolina", reference: 1.777, override: null, consumption: "6" },
  diesel: { label: "Gasóleo", reference: 1.715, override: null, consumption: "6" }
};
const chargingRates = { home: "0,1496", public: "0,45" };
const inputLabels = {
  distance: "a distância mensal em quilómetros inteiros",
  electricRate: "o preço da eletricidade",
  evUse: "o consumo do elétrico",
  fuelRate: "o preço do combustível",
  fuelUse: "o consumo do carro a combustão"
};

function selected(group) {
  return document.querySelector('input[name="' + group + '"]:checked').value;
}

function readValue(id) {
  const raw = byId(id).value.trim();
  if (id === "distance") {
    const grouped = raw.replace(/[\u00a0\u202f]/g, " ");
    const integer = /^\d+$/.test(grouped);
    const thousands = /^\d{1,3}(?:\.\d{3})+$/.test(grouped) || /^\d{1,3}(?: \d{3})+$/.test(grouped);
    if (!integer && !thousands) return NaN;
    const value = Number(grouped.replace(/[ .]/g, ""));
    return Number.isSafeInteger(value) ? value : NaN;
  }
  const normalized = raw.replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return NaN;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return NaN;
  if ((id === "evUse" || id === "fuelUse") && value <= 0) return NaN;
  return value;
}

function displayRates() {
  const fuel = fuels[selected("fuel")];
  byId("settingsFuel").textContent = fuel.label;
  byId("fuelRate").value = fuel.override ?? fuelPrice.format(fuel.reference);
  byId("fuelUse").value = fuel.consumption;
  byId("electricRate").value = chargingRates[selected("charging")];
}

function updateChart(electricCents, fuelCents, distance) {
  const fuel = fuels[selected("fuel")];
  const delta = fuelCents - electricCents;
  let label = "Poupança mensal com o elétrico";
  let outcome = "saving";
  if (delta < 0) {
    label = "Custo mensal extra do elétrico";
    outcome = "higher";
  } else if (delta === 0) {
    label = "Diferença mensal · custos iguais";
    outcome = "equal";
  }
  byId("results").parentElement.dataset.outcome = outcome;
  byId("differenceLabel").textContent = label;
  byId("difference").textContent = currency.format(Math.abs(delta) / 100);
  byId("resultDistance").textContent = "Estimativa para " + kilometres.format(distance) + " km por mês";
  byId("fuelLabel").textContent = fuel.label;
  byId("electricCost").textContent = currency.format(electricCents / 100);
  byId("fuelCost").textContent = currency.format(fuelCents / 100);
  const scale = Math.max(electricCents, fuelCents, 1);
  byId("electricBar").style.width = (electricCents / scale * 100) + "%";
  byId("fuelBar").style.width = (fuelCents / scale * 100) + "%";
}

function calculate() {
  const values = {};
  let error = "";
  for (const [id, label] of Object.entries(inputLabels)) {
    const value = readValue(id);
    const invalid = !Number.isFinite(value);
    byId(id).setAttribute("aria-invalid", String(invalid));
    if (invalid && !error) error = "Verifica " + label + ".";
    values[id] = value;
  }
  byId("decrease").disabled = values.distance === 0;

  // Distância × consumo por 100 km × preço = custo em cêntimos.
  const electricCents = Math.round(values.distance * values.evUse * values.electricRate);
  const fuelCents = Math.round(values.distance * values.fuelUse * values.fuelRate);
  if (!error && (!Number.isSafeInteger(electricCents) || !Number.isSafeInteger(fuelCents))) {
    error = "Verifica a distância, os preços e os consumos introduzidos.";
  }
  if (!error) updateChart(electricCents, fuelCents, values.distance);
  byId("results").hidden = Boolean(error);
  byId("resultActions").hidden = Boolean(error);
  byId("resultError").hidden = !error;
  byId("resultError").textContent = error;
  byId("shareStatus").textContent = "";
  byId("shareText").hidden = true;
}

document.querySelectorAll('input[type="radio"]').forEach(radio => {
  radio.addEventListener("change", () => {
    displayRates();
    calculate();
  });
});
for (const id of Object.keys(inputLabels)) {
  byId(id).addEventListener("input", () => {
    const fuel = fuels[selected("fuel")];
    if (id === "electricRate") chargingRates[selected("charging")] = byId(id).value;
    if (id === "fuelRate") fuel.override = byId(id).value;
    if (id === "fuelUse") fuel.consumption = byId(id).value;
    calculate();
  });
}

function adjustDistance(step) {
  const distance = readValue("distance");
  byId("distance").value = Math.max(0, (Number.isFinite(distance) ? distance : 0) + step);
  calculate();
}
byId("decrease").addEventListener("click", () => adjustDistance(-100));
byId("increase").addEventListener("click", () => adjustDistance(100));

async function loadFuelPrices(resetOverrides = false) {
  const button = byId("refreshFuel");
  const source = byId("priceSource");
  const before = { petrol: fuels.petrol.override, diesel: fuels.diesel.override };
  button.disabled = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch("data/precos-combustiveis.json", { cache: "no-cache", signal: controller.signal });
    if (!response.ok) throw new Error("Preços indisponíveis");
    const data = await response.json();
    if (![data.gasolina95, data.gasoleoSimples].every(value => Number.isFinite(value) && value > 0)) {
      throw new Error("Preços inválidos");
    }
    fuels.petrol.reference = data.gasolina95;
    fuels.diesel.reference = data.gasoleoSimples;
    if (resetOverrides) {
      for (const key of Object.keys(fuels)) {
        if (fuels[key].override === before[key]) fuels[key].override = null;
      }
    }
    const sourceInfo = [data.fonte, data.data].filter(Boolean).join(" · ");
    source.textContent = "Preços de referência do combustível" + (sourceInfo ? " — " + sourceInfo : "") + ".";
    displayRates();
    calculate();
  } catch {
    source.textContent = "Preços de referência indisponíveis. O cálculo usa os valores apresentados, que podes editar.";
  } finally {
    button.disabled = false;
    clearTimeout(timer);
  }
}
byId("refreshFuel").addEventListener("click", () => loadFuelPrices(true));

byId("print").addEventListener("click", () => window.print());
byId("share").addEventListener("click", async () => {
  const text = [
    byId("resultDistance").textContent,
    "Elétrico: " + byId("electricCost").textContent,
    byId("fuelLabel").textContent + ": " + byId("fuelCost").textContent,
    byId("differenceLabel").textContent + ": " + byId("difference").textContent,
    location.href
  ].join("\n");
  try {
    if (navigator.share) {
      await navigator.share({ title: "Comparação de custos · EletriGO", text });
      return;
    }
  } catch (error) {
    if (error.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(text);
    byId("shareStatus").textContent = "Resultado copiado.";
  } catch {
    byId("shareStatus").textContent = "Seleciona e copia o resultado para partilhar.";
    const field = byId("shareText");
    field.value = text;
    field.hidden = false;
    field.focus();
    field.select();
  }
});

displayRates();
calculate();
loadFuelPrices();
