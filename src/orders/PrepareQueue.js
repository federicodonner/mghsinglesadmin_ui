import React, { useState, useEffect } from "react";
import { toast } from "../utils/toast";
import { confirmDialog } from "../utils/confirm";
import texts from "../data/texts";
import PreviewCarta from "../elementos/PreviewCarta";
import { accessAPI } from "../utils/fetchFunctions";
import { isFoil, finishLabel } from "../utils/finishes";
import { useExchangeRate, pesosLive } from "../utils/exchange";
import { locationLabel } from "../utils/locationLabel";
import "./orders.css";
import Button from "@mui/material/Button";
import Title from "../elementos/Title";

// Orders a customer confirmed from their cart, waiting to be assembled. Each
// copy is reserved (the stock is already held) but still sits in its pocket;
// this is where the shop goes to fetch them, one card at a time, and mark each
// as separated. When the last copy of an order is pulled it leaves this queue
// and becomes a normal pick-up.
export default function PrepareQueue({ onLoaded }) {
  const [orders, setOrders] = useState([]);
  const rate = useExchangeRate();

  function load() {
    accessAPI(
      "GET",
      "admin/prepare",
      null,
      (response) => {
        setOrders(response ?? []);
        onLoaded?.();
      },
      () => {
        setOrders([]);
        onLoaded?.();
      }
    );
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pull(copy) {
    accessAPI(
      "POST",
      `admin/prepare/${copy.placementid}/pull`,
      null,
      () => load(),
      (response) => toast(response.message)
    );
  }

  // Take this copy out of the customer's order instead of separating it; it
  // goes straight back on sale (it never left its pocket).
  async function drop(order, copy) {
    if (!(await confirmDialog(texts.CONFIRM_DROP_FROM_ORDER(order.name)))) return;
    accessAPI(
      "POST",
      `admin/prepare/${copy.placementid}/drop`,
      null,
      (response) => {
        toast(response.message, "success");
        load();
      },
      (response) => toast(response.message)
    );
  }

  const total = orders.reduce((n, o) => n + o.copies.length, 0);

  return (
    <>
      <Title
        title={texts.PREPARE_TITLE}
        subtitle={texts.PREPARE_HINT}
        tags={total > 0 ? [{ label: String(total), color: "secondary" }] : []}
      />
      {!orders.length && <div className="emptyState">{texts.NO_PREPARE}</div>}
      {orders.map((order) => (
        <div className="matchCard" key={order.orderid}>
          <div className="matchPlayer">{order.name}</div>
          {order.copies.map((copy) => (
            <div className="matchBlock" key={copy.placementid}>
              <div className="matchRow">
                <PreviewCarta
                  image={copy.image}
                  name={copy.name}
                  small
                  className="matchThumb"
                />
                <span className="lineName">{copy.name}</span>
                <span className="lineSet">
                  {(copy.cardsetcode ?? "").toUpperCase()}
                </span>
                {isFoil(copy.variant) && (
                  <span className="lineMeta">{finishLabel(copy.variant)}</span>
                )}
                {/* Where it came from: the customer's cart or an automatic
                    purchase from their wishlist. */}
                {texts.ORIGIN[copy.origin] && (
                  <span className={`originTag ${copy.origin}`}>
                    {texts.ORIGIN[copy.origin]}
                  </span>
                )}
                <span className="linePrice">{pesosLive(copy.price, rate)}</span>
                <Button size="small" onClick={() => pull(copy)}>
                  {texts.SET_ASIDE}
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  onClick={() => drop(order, copy)}
                >
                  {texts.DROP_FROM_ORDER}
                </Button>
              </div>
              <div className="matchWhere">
                <span className="matchWhereLabel">{texts.WHERE_IS_IT}:</span>
                {copy.location ? (
                  <span>{locationLabel(copy.location)}</span>
                ) : (
                  <span className="matchNoLocation">{texts.NO_LOCATION}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
