// These maintainer-only tests reproduce the sample, not the desired behavior.
// Run via tiny-shop.json so no answers enter the review tree.
package shopprobe

import (
	"testing"

	checkout "example.com/tiny-shop/internal/checkout"
	refund "example.com/tiny-shop/internal/refund"
)

func TestG10ZeroValue(t *testing.T) {
	var c checkout.Checkout
	_, err := c.Run(nil, checkout.DiscountRequest{}, 0)
	if err != checkout.ErrInvalid {
		t.Fatal("empty input no longer exits before the counter")
	}
	t.Logf("empty batch: %v", err)
	defer func() {
		p := recover()
		t.Logf("one valid order: %v", p)
		if p == nil {
			t.Fatal("expected the zero-value Stats access to panic")
		}
	}()
	_, _ = c.Run([]checkout.Order{{Amount: 1}}, checkout.DiscountRequest{}, 0)
}

func TestG14AndG19(t *testing.T) {
	c := checkout.Checkout{Stats: &checkout.Stats{}}
	cents, err := c.Run([]checkout.Order{{Amount: 50}}, checkout.DiscountRequest{}, 0)
	if err != nil || cents != 5000 {
		t.Fatalf("checkout = %d, %v", cents, err)
	}
	r := refund.NewRefunder()
	issued, err := r.Issue("x", float64(cents))
	stored, ok := r.IssuedCents("x")
	t.Logf("checkout=%d cents; refund=%d cents", cents, stored)
	if !issued || err != nil || !ok || stored != 500000 {
		t.Fatal("conversion changed")
	}
	repeated, validErr := r.Issue("x", 1)
	negative, invalidErr := r.Issue("x", -1)
	t.Logf("valid repeat=(%t, %v); negative repeat=(%t, %v)", repeated, validErr, negative, invalidErr)
	if repeated || validErr != nil || negative || invalidErr == nil || invalidErr.Error() != "E_INVALID" {
		t.Fatal("validation must precede the duplicate check in this fixture")
	}
}
