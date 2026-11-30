import React, { useState, useEffect } from "react";
import { toast } from "../utils/toast";
import { confirmDialog } from "../utils/confirm";
import Header from "../header/Header";
import Loader from "../loader/Loader";
import { useNavigate } from "react-router-dom";
import texts from "../data/texts";
// The shared "where the card is" line — a private copy here used to
// drift, and had no case for an edition box at all.
import { locationLabel } from "../utils/locationLabel";
import { accessAPI, logout, sessionEnded } from "../utils/fetchFunctions";
import { isFoil, finishLabel } from "../utils/finishes";
import { gradeParts } from "../utils/grade";
import {
  useExchangeRate,
  formatPesos,
  pesosFrozenOrLive,
} from "../utils/exchange";
import Title from "../elementos/Title";
import SideForm from "../elementos/SideForm";
import "./orders.css";
import Accordion from "@mui/material/Accordion";
import AccordionSummary from "@mui/material/AccordionSummary";
import AccordionDetails from "@mui/material/AccordionDetails";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

const money = (value) => `U$S ${Number(value).toFixed(2)}`;

// Which pick-up box the bag is waiting in: free text, saved when the field
// loses focus (or on Enter) and only if it changed. Saved silently — the
// summary tag updating is the confirmation; only an error gets a toast.
function PickupBoxField({ order, onSaved }) {
  const [value, setValue] = useState(order.pickupbox ?? "");
  const [saving, setSaving] = useState(false);

  function save() {
    const next = value.trim();
    if (next === (order.pickupbox ?? "")) return;
    setSaving(true);
    accessAPI(
      "PUT",
      `admin/order/${order.id}/pickupbox`,
      { pickupbox: next },
      (response) => {
        setSaving(false);
        setValue(response.pickupbox ?? "");
        onSaved(order.id, response.pickupbox ?? null);
      },
      (response) => {
        setSaving(false);
        toast(response.message);
      }
    );
  }

  return (
    <TextField
      size="small"
      label={texts.PICKUP_BOX}
      placeholder={texts.PICKUP_BOX_PLACEHOLDER}
      value={value}
      disabled={saving}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.target.blur();
      }}
      inputProps={{ maxLength: 100 }}
      sx={{ mt: 1.5, width: 280, maxWidth: "100%" }}
    />
  );
}

function formatDate(seconds) {
  if (!seconds) return "";
  const date = new Date(seconds * 1000);
  return (
    String(date.getDate()).padStart(2, "0") +
    "/" +
    String(date.getMonth() + 1).padStart(2, "0") +
    "/" +
    date.getFullYear()
  );
}

// The shop's side of reservations: who is holding what, and the two buttons
// that close an order out. Completing writes real sale rows, so the consignor
// is owed their share exactly as with a counter sale.
export default function Orders() {
  const [loader, setLoader] = useState(true);
  const [orders, setOrders] = useState([]);
  // Where the cards from a just-cancelled bag have to go back to.
  const [refile, setRefile] = useState(null);
  const [pendingOnly, setPendingOnly] = useState(true);
  // The charge sidebar: {order, credit} while it is open, credit null while
  // the customer's balance is still loading.
  const [charging, setCharging] = useState(null);
  const [method, setMethod] = useState("cash");
  // Everything the customer touches — order totals AND their store credit — is
  // shown in pesos, converted at today's rate. Frozen order pesos win when they
  // exist; credit (a dollar balance) is converted live.
  const rate = useExchangeRate();
  const pesos = (usd) =>
    rate != null ? formatPesos(Math.round(Number(usd) * rate)) : money(usd);

  const navigate = useNavigate();

  function bail(response) {
    toast(response.message);
    if (sessionEnded(response)) {
      logout();
      navigate("/login");
    }
  }

  function load() {
    accessAPI(
      "GET",
      "admin/order",
      null,
      (response) => {
        setOrders(response);
        setLoader(false);
      },
      bail
    );
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(order, action, confirmText, body) {
    if (confirmText && !(await confirmDialog(confirmText))) return;
    accessAPI(
      "POST",
      `admin/order/${order.id}/${action}`,
      body ?? null,
      (response) => {
        // Cancelling empties a bag, so say where each card goes back. Shown as
        // a panel rather than an alert, which would be dismissed and lost
        // before anyone had walked to the shelf.
        if (response?.refile?.length) setRefile(response.refile);
        // Paying with credit reports the split, so the till knows what cash
        // to actually take.
        if (response?.creditused !== undefined) {
          toast(
            `${response.message} ${texts.CREDIT_USED} ${pesos(response.creditused)}` +
              (Number(response.cashdue) > 0
                ? ` · ${texts.CASH_DUE} ${pesos(response.cashdue)}`
                : ""),
            "success"
          );
        } else if (response?.message && action !== "cancel") {
          toast(response.message, "success");
        }
        setCharging(null);
        load();
      },
      (response) => toast(response.message)
    );
  }

  // Keep the list in step after a box is saved, without reloading it.
  function setPickupBox(id, pickupbox) {
    setOrders((current) =>
      current.map((o) => (o.id === id ? { ...o, pickupbox } : o))
    );
  }

  // Take one card out of a pending bag. Copies already pulled show up on the
  // refile panel with their coordinates; the total recomputes from the lines
  // that remain, and removing the last line cancels the order.
  async function removeLine(order, line) {
    if (!(await confirmDialog(texts.CONFIRM_REMOVE_LINE))) return;
    accessAPI(
      "DELETE",
      `admin/order/${order.id}/line/${line.id}`,
      null,
      (response) => {
        if (response?.refile?.length) setRefile(response.refile);
        toast(response.message, "success");
        load();
      },
      (response) => toast(response.message)
    );
  }

  // Charging an order with a customer behind it opens the sidebar: cash, or
  // the credit the store owes them for their own sold cards. All-withdrawal
  // bags have nothing to choose, so they keep the plain confirmation.
  // (Counter bags never get here: they are delivered and charged at once.)
  function startCharge(order) {
    if (Number(order.total) <= 0) {
      act(order, "charge", texts.CONFIRM_CHARGE);
      return;
    }
    setMethod("cash");
    setCharging({ order, saleMoney: null, storeCredit: null });
    accessAPI(
      "GET",
      `admin/credit/${order.player.id}`,
      null,
      (response) =>
        setCharging((current) =>
          current?.order.id === order.id
            ? {
                ...current,
                saleMoney: Number(response.saleMoney),
                storeCredit: Number(response.storeCredit),
              }
            : current
        ),
      () =>
        setCharging((current) =>
          current?.order.id === order.id
            ? { ...current, saleMoney: 0, storeCredit: 0 }
            : current
        )
    );
  }

  // A pending bag lists only the cards already separated: the API leaves out
  // copies still on Home's prepare queue (counted in `waiting`), and bags
  // with nothing separated yet are not listed at all.
  //
  // Delivering and charging are separate steps, so an order stays "open" —
  // and on the default view — until it is both delivered and charged.
  const isOpen = (order) =>
    order.status === "pending" || (order.status === "completed" && !order.paid);
  const shown = pendingOnly ? orders.filter(isOpen) : orders;

  // What an open customer order still needs, in red on its card.
  const missingText = (order) => {
    if (!order.player || !isOpen(order)) return null;
    const undelivered = order.status === "pending";
    if (undelivered && !order.paid) return texts.MISSING_BOTH;
    if (undelivered) return texts.MISSING_DELIVERY;
    return texts.MISSING_PAYMENT;
  };

  return (
    <div>
      <Header showMenu={true} loggedIn={true} />
      {loader && <Loader color="blue" />}
      {!loader && (
        <div className="ordersContainer">
          {/* The match queue lives on Home now — it is the first thing a
              shift should see, not an appendix to the order list. */}

          {/* Left on screen until dismissed: it is a physical to-do. */}
          {refile && (
            <div className="refilePanel">
              <div className="refileTitle">{texts.REFILE_TITLE}</div>
              <div className="demandHint">{texts.REFILE_HINT}</div>
              {refile.map((item) => (
                <div className="refileRow" key={item.placementid}>
                  <span className="lineName">{item.name}</span>
                  <span className="lineSet">
                    {(item.cardsetcode ?? "").toUpperCase()}
                  </span>
                  <span className="refileWhere">{locationLabel(item)}</span>
                </div>
              ))}
              <Button size="small" onClick={() => setRefile(null)}>
                {texts.REFILE_DONE}
              </Button>
            </div>
          )}

          <Title
            title={texts.ORDERS_TITLE}
            buttons={[
              {
                label: pendingOnly ? texts.SHOW_ALL : texts.SHOW_PENDING,
                variant: "outlined",
                onClick: () => setPendingOnly(!pendingOnly),
              },
            ]}
          />

          {!shown.length && <div className="emptyState">{texts.NO_ORDERS}</div>}

          {/* One accordion per order, closed by default. Closed, it says who,
              what is still missing and how much; open, it shows the cards and
              the actions. Uncontrolled and keyed by id, so an order stays open
              across the reload that follows an action. */}
          {shown.map((order) => (
            <Accordion
              key={order.id}
              className={`orderCard ${order.status}`}
              disableGutters
              elevation={0}
              slotProps={{ transition: { unmountOnExit: true } }}
            >
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{
                  px: 1.75,
                  "& .MuiAccordionSummary-content": { my: 1.25 },
                }}
              >
              <div className="orderHeader">
                {/* A pending card IS the pick-up list, so "Reservado" and the
                    date said nothing; status and date only matter for history
                    rows, where they tell closed orders apart. */}
                {order.status !== "pending" && (
                  <span className={`orderStatus ${order.status}`}>
                    {texts[`ORDER_STATUS_${order.status}`] ?? order.status}
                  </span>
                )}
                {/* A bag with nobody behind it was rung up at the till. */}
                <span className="orderPlayer">
                  {order.player?.name ?? texts.SELL_TITLE}
                </span>
                {order.status !== "pending" && (
                  <span className="orderDate">{formatDate(order.created)}</span>
                )}
                {missingText(order) && (
                  <span className="orderMissing">{missingText(order)}</span>
                )}
                {/* Where the bag is waiting, readable without opening. */}
                {order.pickupbox && (
                  <span className="orderBox">
                    {texts.PICKUP_BOX_AT} {order.pickupbox}
                  </span>
                )}
                <span className="orderTotal">
                  {texts.ORDER_TOTAL}{" "}
                  {pesosFrozenOrLive(order.total, order.totalpesos, rate)}
                </span>
              </div>
              </AccordionSummary>
              <AccordionDetails sx={{ px: 1.75, pt: 0, pb: 1.5 }}>
              <div className="orderLines">
                {order.lines.map((line) => (
                  <div className="orderLine" key={line.id}>
                    <span className="lineQuantity">{line.quantity}</span>
                    <span className="lineName">{line.name}</span>
                    <span className="lineSet">
                      {(line.cardsetcode ?? "").toUpperCase()}
                    </span>
                    {gradeParts(line).map((part) => (
                      <span className="lineMeta" key={part}>
                        {part}
                      </span>
                    ))}
                    {isFoil(line.variant) && (
                      <span className="lineMeta">{finishLabel(line.variant)}</span>
                    )}
                    {/* Where it came from — a counter sale says nothing. */}
                    {texts.ORIGIN[line.origin] && (
                      <span className={`originTag ${line.origin}`}>
                        {texts.ORIGIN[line.origin]}
                      </span>
                    )}
                    <span className="linePrice">
                      {pesosFrozenOrLive(line.price, line.pricepesos, rate)}
                    </span>
                    {/* A paid bag is frozen: what was charged is handed over. */}
                    {order.status === "pending" && !order.paid && (
                      <Button
                        variant="outlined"
                        color="error"
                        size="small"
                        onClick={() => removeLine(order, line)}
                      >
                        {texts.REMOVE_LINE}
                      </Button>
                    )}
                  </div>
                ))}
              </div>

              {/* More of this customer's cards are still to separate on Home.
                  They are not part of this pick-up until somebody pulls them. */}
              {order.status === "pending" && order.waiting > 0 && (
                <div className="pickupNote">
                  {texts.WAITING_TO_SEPARATE(order.waiting)}
                </div>
              )}

              {/* Which pick-up box the bag is in — only for a customer order
                  still waiting on something; a closed one just shows it. */}
              {order.player && isOpen(order) && (
                <PickupBoxField order={order} onSaved={setPickupBox} />
              )}

              {/* A counter bag is handed over and paid at once, as at the
                  till. A customer order is delivered and charged separately,
                  in either order; it can be cancelled until it is paid. */}
              {isOpen(order) && (
                <div className="orderActions">
                  {!order.player ? (
                    <Button
                      onClick={() =>
                        act(order, "complete", texts.CONFIRM_COMPLETE)
                      }
                    >
                      {texts.COMPLETE_ORDER}
                    </Button>
                  ) : (
                    <>
                      {order.status === "pending" && (
                        <Button
                          onClick={() =>
                            act(order, "deliver", texts.CONFIRM_DELIVER)
                          }
                        >
                          {texts.DELIVER_ORDER}
                        </Button>
                      )}
                      {!order.paid && (
                        <Button onClick={() => startCharge(order)}>
                          {texts.CHARGE_ORDER}
                        </Button>
                      )}
                    </>
                  )}
                  {order.status === "pending" && !order.paid && (
                    <Button
                      variant="outlined"
                      color="error"
                      onClick={() =>
                        act(order, "cancel", texts.CONFIRM_CANCEL_ORDER)
                      }
                    >
                      {texts.CANCEL_ORDER}
                    </Button>
                  )}
                </div>
              )}
              </AccordionDetails>
            </Accordion>
          ))}

        </div>
      )}

      {/* How is this order being paid: cash across the counter, or the credit
          the store owes this customer for their own sold cards. Credit covers
          what it can and the sidebar says the cash remainder up front, so
          nobody discovers it at the till. */}
      <SideForm
        open={Boolean(charging)}
        onClose={() => setCharging(null)}
        title={texts.CHARGE_TITLE}
      >
        {charging && (
          <Stack spacing={2}>
            <Typography variant="body2">
              {charging.order.player?.name} — {texts.ORDER_TOTAL}{" "}
              <strong>
                {pesosFrozenOrLive(
                  charging.order.total,
                  charging.order.totalpesos,
                  rate
                )}
              </strong>
            </Typography>
            {/* Both balances, kept apart. Store credit is spent first (it can
                only be spent, never cashed out), then the sale money. */}
            <Box>
              <Typography variant="body2" color="text.secondary">
                {texts.SALE_MONEY_SHORT}{" "}
                {charging.saleMoney === null ? "…" : pesos(charging.saleMoney)}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {texts.STORE_CREDIT_SHORT}{" "}
                {charging.storeCredit === null ? "…" : pesos(charging.storeCredit)}
              </Typography>
            </Box>
            <RadioGroup
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <FormControlLabel
                value="cash"
                control={<Radio size="small" />}
                label={texts.PAY_CASH}
              />
              <FormControlLabel
                value="credit"
                control={<Radio size="small" />}
                // Always available: a bill bigger than the balances takes
                // store credit negative instead of asking for cash.
                disabled={charging.saleMoney === null}
                label={texts.PAY_WITH_CREDIT}
              />
            </RadioGroup>
            {method === "credit" &&
              charging.saleMoney !== null &&
              charging.storeCredit !== null &&
              (() => {
                // Work the split in the SAME pesos the total is shown in, so
                // the parts add back to the total exactly. Positive store
                // credit first, then sale money, and the rest goes on store
                // credit, taking it negative — no cash.
                const totalP =
                  charging.order.totalpesos != null
                    ? Number(charging.order.totalpesos)
                    : rate != null
                    ? Math.round(Number(charging.order.total) * rate)
                    : Number(charging.order.total);
                const toP = (usd) =>
                  rate != null ? Math.round(Number(usd) * rate) : Number(usd);
                const fmt = (v) => (rate != null ? formatPesos(v) : money(v));
                const storeP = toP(charging.storeCredit);
                const storeUsed = Math.max(0, Math.min(storeP, totalP));
                const saleUsed = Math.max(
                  0,
                  Math.min(toP(charging.saleMoney), totalP - storeUsed)
                );
                const owedP = totalP - storeUsed - saleUsed;
                const storeAfter = storeP - storeUsed - owedP;
                return (
                  <Box>
                    {storeUsed > 0 && (
                      <Typography variant="body2">
                        {texts.STORE_CREDIT_SHORT} {fmt(storeUsed)}
                      </Typography>
                    )}
                    {saleUsed > 0 && (
                      <Typography variant="body2">
                        {texts.SALE_MONEY_SHORT} {fmt(saleUsed)}
                      </Typography>
                    )}
                    {owedP > 0 && (
                      <Typography variant="body2" color="error.main">
                        {texts.STORE_CREDIT_OVERDRAWN} {fmt(owedP)} ·{" "}
                        {texts.STORE_CREDIT_AFTER} {fmt(storeAfter)}
                      </Typography>
                    )}
                  </Box>
                );
              })()}
            <Button
              onClick={() =>
                act(charging.order, "charge", null, {
                  paywithcredit: method === "credit",
                })
              }
            >
              {texts.CHARGE_ORDER}
            </Button>
          </Stack>
        )}
      </SideForm>
    </div>
  );
}
