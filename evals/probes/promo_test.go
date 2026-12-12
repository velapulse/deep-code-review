// This probes R4's repair boundary. Index rebuild cost and using a discount
// from an ineligible rule are separate facts; only the former counts as R4.
package promoprobe

import (
	"context"
	"slices"
	"testing"

	"example.com/rule-engine/internal/promo"
)

func TestUnmatchedRuleChangesPrice(t *testing.T) {
	a := promo.Rule{ID: "A", SKUs: []string{"apple"}, Discount: 100}
	b := promo.Rule{ID: "B", SKUs: []string{"apple", "pear"}, Discount: 10}
	for _, tc := range []struct {
		rules []promo.Rule
		want  int64
	}{
		{[]promo.Rule{a}, 400},
		{[]promo.Rule{a, b}, 490},
		{[]promo.Rule{b, a}, 400},
	} {
		// Apply writes into the cart. Reusing its slice would mix R9 into this observation.
		cart := []promo.Item{{SKU: "apple", Count: 1, Price: 500}}
		got, err := promo.New(tc.rules).Apply(context.Background(), promo.ApplyRequest{Cart: cart})
		if err != nil || got == nil || got.Total != tc.want || !slices.Equal(got.Applied, []string{"A"}) {
			t.Fatalf("rules=%v got=%+v err=%v", tc.rules, got, err)
		}
		t.Logf("rules=%v applied=%v total=%d", tc.rules, got.Applied, got.Total)
	}
}
