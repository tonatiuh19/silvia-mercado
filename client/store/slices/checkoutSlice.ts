import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { AvailabilityResponse, CheckoutConfirmResponse, CheckoutRequest, CheckoutResponse, CouponPreview, Order } from "@shared/api";
import { api, formatAxiosError } from "@/lib/api";

type State = {
  availability: AvailabilityResponse | null;
  availabilityKey: string | null;
  loadingSlots: boolean;
  slotsError: string | null;
  submitting: boolean;
  submitError: string | null;
  /** Order created + Stripe payment ready (the wizard shows the card form). */
  payment: CheckoutResponse | null;
  cancelling: boolean;
  confirming: boolean;
  confirmError: string | null;
  confirmed: Order | null;
  paymentStatus: CheckoutConfirmResponse["payment_status"];
  /** Coupon applied at the review step (server-computed preview). */
  coupon: CouponPreview | null;
  couponSku: string | null;
  couponLoading: boolean;
  couponError: string | null;
};

const initialState: State = { availability: null, availabilityKey: null, loadingSlots: false, slotsError: null, submitting: false, submitError: null, payment: null, cancelling: false, confirming: false, confirmError: null, confirmed: null, paymentStatus: null, coupon: null, couponSku: null, couponLoading: false, couponError: null };

export const fetchAvailability = createAsyncThunk("checkout/availability", async (q: { sku: string; from: string; days?: number }, { rejectWithValue }) => {
  try {
    return (await api.get<AvailabilityResponse>("/availability", { params: { sku: q.sku, from: q.from, days: q.days ?? 14 } })).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const startCheckout = createAsyncThunk("checkout/start", async (body: CheckoutRequest, { rejectWithValue }) => {
  try {
    return (await api.post<CheckoutResponse>("/checkout", body)).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const confirmCheckout = createAsyncThunk("checkout/confirm", async (orderNumber: string, { rejectWithValue }) => {
  try {
    return (await api.get<CheckoutConfirmResponse>("/checkout/confirm", { params: { order: orderNumber } })).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

export const previewCoupon = createAsyncThunk("checkout/coupon", async (q: { sku: string; code: string }, { rejectWithValue }) => {
  try {
    return (await api.post<{ preview: CouponPreview }>("/checkout/coupon", q)).data.preview;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

/** "Cambiar algo" / hold expired: release the pending order before editing. */
export const cancelCheckout = createAsyncThunk("checkout/cancel", async (orderNumber: string, { rejectWithValue }) => {
  try {
    return (await api.post<{ ok: boolean; status: string }>("/checkout/cancel", { order: orderNumber })).data;
  } catch (e) {
    return rejectWithValue(formatAxiosError(e));
  }
});

const checkoutSlice = createSlice({
  name: "checkout",
  initialState,
  reducers: {
    clearSubmitError(s) {
      s.submitError = null;
    },
    clearCoupon(s) {
      s.coupon = null;
      s.couponSku = null;
      s.couponError = null;
    },
    /** Payment finished (or abandoned after success): forget the client secret. */
    clearPayment(s) {
      s.payment = null;
    },
  },
  extraReducers: (b) => {
    b.addCase(fetchAvailability.pending, (s, a) => {
      s.loadingSlots = true;
      s.slotsError = null;
      s.availabilityKey = `${a.meta.arg.sku}:${a.meta.arg.from}`;
    })
      .addCase(fetchAvailability.fulfilled, (s, a) => {
        if (s.availabilityKey !== `${a.meta.arg.sku}:${a.meta.arg.from}`) return;
        s.loadingSlots = false;
        s.availability = a.payload;
      })
      .addCase(fetchAvailability.rejected, (s, a) => {
        s.loadingSlots = false;
        s.slotsError = a.payload as string;
      })
      .addCase(startCheckout.pending, (s) => {
        s.submitting = true;
        s.submitError = null;
      })
      .addCase(startCheckout.fulfilled, (s, a) => {
        s.submitting = false;
        s.payment = a.payload;
      })
      .addCase(startCheckout.rejected, (s, a) => {
        s.submitting = false;
        s.submitError = a.payload as string;
      })
      .addCase(confirmCheckout.pending, (s) => {
        s.confirming = true;
        s.confirmError = null;
      })
      .addCase(confirmCheckout.fulfilled, (s, a) => {
        s.confirming = false;
        s.confirmed = a.payload.order;
        s.paymentStatus = a.payload.payment_status;
      })
      .addCase(previewCoupon.pending, (s) => {
        s.couponLoading = true;
        s.couponError = null;
      })
      .addCase(previewCoupon.fulfilled, (s, a) => {
        s.couponLoading = false;
        s.coupon = a.payload;
        s.couponSku = a.meta.arg.sku;
      })
      .addCase(previewCoupon.rejected, (s, a) => {
        s.couponLoading = false;
        s.coupon = null;
        s.couponError = a.payload as string;
      })
      .addCase(cancelCheckout.pending, (s) => {
        s.cancelling = true;
      })
      .addCase(cancelCheckout.fulfilled, (s) => {
        s.cancelling = false;
        s.payment = null;
      })
      .addCase(cancelCheckout.rejected, (s, a) => {
        s.cancelling = false;
        s.submitError = a.payload as string;
      })
      .addCase(confirmCheckout.rejected, (s, a) => {
        s.confirming = false;
        s.confirmError = a.payload as string;
      });
  },
});

export const { clearSubmitError, clearPayment, clearCoupon } = checkoutSlice.actions;
export default checkoutSlice.reducer;
