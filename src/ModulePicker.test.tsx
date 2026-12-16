import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ModulePicker } from "./ModulePicker";
const androidLocalFirst = vi.hoisted(() => vi.fn(() => false));
vi.mock("./native-local/route", () => ({ androidLocalFirst }));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  androidLocalFirst.mockReturnValue(false);
});
it("switches directly between available modules and omits the unavailable Farming module", () => {
  const select = vi.fn();
  const { rerender } = render(
    <ModulePicker language="bn" active="khata" onSelect={select} />,
  );
  fireEvent.click(screen.getByText("মডিউল"));
  expect(screen.queryByRole("button", { name: /ফার্মিং/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^লটারি$/ }));
  expect(select).toHaveBeenCalledWith("lottery");
  expect(screen.getByText("মডিউল").closest("details")).not.toHaveAttribute(
    "open",
  );
  rerender(<ModulePicker language="en" active="lottery" onSelect={select} />);
  fireEvent.click(screen.getByRole("button", { name: /Khata/ }));
  expect(select).toHaveBeenCalledWith("khata");
});
it('opens Customer view directly and exposes the reverse module route with current-page state',()=>{
 const select=vi.fn();const {rerender}=render(<ModulePicker language="en" active="khata" onSelect={select}/>);fireEvent.click(screen.getByText('Modules'));fireEvent.click(screen.getByRole('button',{name:/Customer view/}));expect(select).toHaveBeenLastCalledWith('customer');expect(screen.getByText('Modules').closest('details')).not.toHaveAttribute('open');
 rerender(<ModulePicker language="hi" active="customer" onSelect={select}/>);expect(screen.getByRole('button',{name:/ग्राहक दृश्य/})).toHaveAttribute('aria-current','page');fireEvent.click(screen.getByText('मॉड्यूल'));fireEvent.click(screen.getByRole('button',{name:/^लॉटरी$/}));expect(select).toHaveBeenLastCalledWith('lottery');
});

it('lists five visible modules and opens Results while planned Daily accounts stays disabled', () => {
  const select = vi.fn()
  render(<ModulePicker language="en" active="results" onSelect={select}/>)
  fireEvent.click(screen.getByText('Modules'))
  expect(screen.getAllByRole('button')).toHaveLength(5)
  expect(screen.getByRole('button', { name: /Daily accounts/ })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Lottery results' })).toHaveAttribute('aria-current', 'page')
  fireEvent.click(screen.getByRole('button', { name: 'Lottery results' }))
  expect(select).toHaveBeenCalledWith('results')
})

it.each([
  ["Android with Daily Ledger enabled", true, "enabled", true],
  ["Android with Daily Ledger disabled", true, "disabled", false],
  ["Web with the native flag enabled", false, "enabled", false],
] as const)("only offers the native Daily route through the module picker: %s", (_label, android, flag, allowed) => {
  androidLocalFirst.mockReturnValue(android);
  vi.stubEnv("VITE_KHATA_DAILY_LEDGER", flag);
  const select = vi.fn();
  const { rerender } = render(<ModulePicker language="en" active="khata" onSelect={select} />);
  const summary = screen.getByText("Modules");
  fireEvent.click(summary);
  const details = summary.closest("details");
  expect(details).toHaveAttribute("open");

  expect(screen.queryByRole("button", { name: /Farming/ })).not.toBeInTheDocument();
  expect(select).not.toHaveBeenCalled();

  const daily = screen.getByRole("button", { name: /Daily accounts/ });
  if (!allowed) {
    expect(daily).toBeDisabled();
    fireEvent.click(daily);
    expect(select).not.toHaveBeenCalled();
    expect(details).toHaveAttribute("open");
    return;
  }

  expect(daily).toBeEnabled();
  fireEvent.click(daily);
  expect(select).toHaveBeenCalledExactlyOnceWith("daily");
  expect(details).not.toHaveAttribute("open");
  rerender(<ModulePicker language="en" active="daily" onSelect={select} />);
  fireEvent.click(summary);
  expect(daily).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("button", { name: /Khata/ })).not.toHaveAttribute("aria-current");
});

it.each([['bn','মডিউল','ফার্মিং'],['hi','मॉड्यूल','फार्मिंग'],['en','Modules','Farming']] as const)(
  'does not advertise Farming in the internal picker (%s)', (language, summary, farm) => {
    render(<ModulePicker language={language} active="khata" onSelect={vi.fn()}/>)
    fireEvent.click(screen.getByText(summary))
    expect(screen.queryByText(farm,{exact:true})).not.toBeInTheDocument()
  },
)
