package mapping_test

import (
	"fmt"
	"github.com/zeromicro/go-zero/core/mapping"
	"reflect"
	"testing"
)

var fusionUnmarshal = mapping.UnmarshalJsonBytes

func TestFusionIntegerOptions(t *testing.T) {
	types := []reflect.Type{reflect.TypeOf(int(0)), reflect.TypeOf(int8(0)), reflect.TypeOf(int16(0)), reflect.TypeOf(int32(0)), reflect.TypeOf(int64(0)), reflect.TypeOf(uint(0)), reflect.TypeOf(uint8(0)), reflect.TypeOf(uint16(0)), reflect.TypeOf(uint32(0)), reflect.TypeOf(uint64(0))}
	for _, typ := range types {
		for _, number := range []int{0, 1, 2} {
			t.Run(fmt.Sprintf("%s/%d", typ, number), func(t *testing.T) {
				shape := reflect.StructOf([]reflect.StructField{{Name: "Value", Type: typ, Tag: `json:"value,options=0|1"`}})
				target := reflect.New(shape)
				err := fusionUnmarshal([]byte(fmt.Sprintf(`{"value":%d}`, number)), target.Interface())
				if number == 2 {
					if err == nil {
						t.Fatal("disallowed integer accepted")
					}
					return
				}
				if err != nil {
					t.Fatalf("allowed integer rejected: %v", err)
				}
				got := target.Elem().Field(0)
				if typ.Kind() >= reflect.Uint && typ.Kind() <= reflect.Uint64 {
					if got.Uint() != uint64(number) {
						t.Fatal("allowed value changed")
					}
				} else if got.Int() != int64(number) {
					t.Fatal("allowed value changed")
				}
			})
		}
	}
}
