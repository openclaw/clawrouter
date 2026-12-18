package grpclb

import (
 "context"
 "fmt"
 "io"
 "net"
 "sync"
 "sync/atomic"
 "testing"
 "time"

 "google.golang.org/grpc"
 "google.golang.org/grpc/balancer"
 "google.golang.org/grpc/credentials"
 lbpb "google.golang.org/grpc/balancer/grpclb/grpc_lb_v1"
 "google.golang.org/grpc/internal/leakcheck"
 "google.golang.org/grpc/peer"
 "google.golang.org/grpc/resolver"
 "google.golang.org/grpc/resolver/manual"
 testpb "google.golang.org/grpc/test/grpc_testing"
)

type fusionClientCreds struct { expected string }
func (c *fusionClientCreds) ClientHandshake(ctx context.Context, authority string, conn net.Conn) (net.Conn, credentials.AuthInfo, error) {
 expected := c.expected
 if expected == "" { expected = authority }
 if deadline, ok := ctx.Deadline(); ok { conn.SetReadDeadline(deadline); defer conn.SetReadDeadline(time.Time{}) }
 buf := make([]byte, len(expected))
 if _, err := io.ReadFull(conn, buf); err != nil { return nil, nil, err }
 if string(buf) != expected { return nil, nil, fmt.Errorf("unexpected test authority %q, want %q", string(buf), expected) }
 return conn, nil, nil
}
func (c *fusionClientCreds) ServerHandshake(conn net.Conn) (net.Conn, credentials.AuthInfo, error) { return nil, nil, fmt.Errorf("client-only test credentials") }
func (c *fusionClientCreds) Info() credentials.ProtocolInfo { return credentials.ProtocolInfo{} }
func (c *fusionClientCreds) Clone() credentials.TransportCredentials { return &fusionClientCreds{expected:c.expected} }
func (c *fusionClientCreds) OverrideServerName(name string) error { c.expected = name; return nil }

type fusionDelivery struct {
 response *lbpb.LoadBalanceResponse
 result chan error
}
type fusionLBStream struct {
 commands chan fusionDelivery
 done chan struct{}
}
type fusionStreamBalancer struct {
 responses chan *lbpb.LoadBalanceResponse
 mu sync.Mutex
 active *fusionLBStream
}
func (b *fusionStreamBalancer) BalanceLoad(stream lbpb.LoadBalancer_BalanceLoadServer) error {
 if _, err := stream.Recv(); err != nil { return err }
 if err := stream.Send(&lbpb.LoadBalanceResponse{LoadBalanceResponseType: &lbpb.LoadBalanceResponse_InitialResponse{InitialResponse: &lbpb.InitialLoadBalanceResponse{}}}); err != nil { return err }
 session := &fusionLBStream{commands: make(chan fusionDelivery), done: make(chan struct{})}
 b.mu.Lock()
 b.active = session
 b.mu.Unlock()
 defer close(session.done)
 go func() { for { if _, err := stream.Recv(); err != nil { return } } }()
 for {
  select {
  case command := <-session.commands:
   err := stream.Send(command.response)
   command.result <- err
   if err != nil { return err }
  case response := <-b.responses:
   if err := stream.Send(response); err != nil { return err }
  case <-stream.Context().Done(): return nil
  }
 }
}

type fusionFixture struct {
 cc *grpc.ClientConn
 client testpb.TestServiceClient
 update func([]resolver.Address)
 resolveNowCount int64
 cleanupResolver func()
 servers []*grpc.Server
 listeners []net.Listener
 lb *fusionStreamBalancer
 lbAddress, remoteAddress, fallbackA, fallbackB string
 remoteIP net.IP
 remotePort int
}
func (f *fusionFixture) close() {
 if f.cc != nil { f.cc.Close() }
 for _, server := range f.servers { server.Stop() }
 for _, listener := range f.listeners { listener.Close() }
 if f.cleanupResolver != nil { f.cleanupResolver() }
}
func fusionNewFixture(t *testing.T) *fusionFixture {
 t.Helper()
 f := &fusionFixture{}
 ready := false
 defer func() { if !ready { f.close() } }()
 backend := func(fallback bool) net.Listener {
  listener, err := net.Listen("tcp", "127.0.0.1:0")
  if err != nil { t.Fatal(err) }
  f.listeners = append(f.listeners, listener)
  f.servers = append(f.servers, startBackends(beServerName, fallback, listener)...)
  return listener
 }
 remote := backend(false)
 f.remoteAddress = remote.Addr().String()
 f.remoteIP = remote.Addr().(*net.TCPAddr).IP
 f.remotePort = remote.Addr().(*net.TCPAddr).Port
 f.fallbackA = backend(true).Addr().String()
 f.fallbackB = backend(true).Addr().String()
 listener, err := net.Listen("tcp", "127.0.0.1:0")
 if err != nil { t.Fatal(err) }
 f.listeners = append(f.listeners, listener)
 f.lbAddress = listener.Addr().String()
 server := grpc.NewServer(grpc.Creds(&serverNameCheckCreds{sn: lbServerName}))
 f.servers = append(f.servers, server)
 f.lb = &fusionStreamBalancer{responses: make(chan *lbpb.LoadBalanceResponse, 16)}
 lbpb.RegisterLoadBalancerServer(server, f.lb)
 go server.Serve(listener)
 r, cleanup := manual.GenerateAndRegisterManualResolver()
 f.cleanupResolver = cleanup
 r.ResolveNowCallback = func(resolver.ResolveNowOption) { atomic.AddInt64(&f.resolveNowCount, 1) }
 ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
 defer cancel()
 f.cc, err = grpc.DialContext(ctx, r.Scheme()+":///"+beServerName,
  grpc.WithTransportCredentials(&fusionClientCreds{}), grpc.WithContextDialer(fakeNameDialer))
 if err != nil { t.Fatal(err) }
 f.client = testpb.NewTestServiceClient(f.cc)
 config := r.CC.ParseServiceConfig(`{"loadBalancingConfig":[{"grpclb":{}}]}`)
 if config.Err != nil { t.Fatal(config.Err) }
 f.update = func(addresses []resolver.Address) { r.UpdateState(resolver.State{Addresses: addresses, ServiceConfig: config}) }
 ready = true
 return f
}
func (f *fusionFixture) addresses(withBalancer bool, fallback string) []resolver.Address {
 result := []resolver.Address{{Addr: fallback, Type: resolver.Backend}}
 if withBalancer { result = append(result, resolver.Address{Addr:f.lbAddress, Type:resolver.GRPCLB, ServerName:lbServerName}) }
 return result
}
func (f *fusionFixture) serverList(t *testing.T) {
 t.Helper()
 response := &lbpb.LoadBalanceResponse{LoadBalanceResponseType:&lbpb.LoadBalanceResponse_ServerList{ServerList:&lbpb.ServerList{Servers:[]*lbpb.Server{{IpAddress:f.remoteIP, Port:int32(f.remotePort), LoadBalanceToken:lbToken}}}}}
 f.send(t, response)
}
func (f *fusionFixture) send(t *testing.T, response *lbpb.LoadBalanceResponse) {
 t.Helper()
 select { case f.lb.responses <- response: case <-time.After(2*time.Second): t.Fatal("balancer response queue timed out") }
}
func (f *fusionFixture) wantPeer(t *testing.T, want string) {
 t.Helper()
 deadline := time.Now().Add(3*time.Second)
 last := "no completed RPC"
 for time.Now().Before(deadline) {
  ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
  var selected peer.Peer
  _, err := f.client.EmptyCall(ctx, &testpb.Empty{}, grpc.WaitForReady(true), grpc.Peer(&selected))
  cancel()
  if err == nil && selected.Addr != nil {
   last = selected.Addr.String()
   if last == want { return }
  } else { last = fmt.Sprint(err) }
  time.Sleep(10*time.Millisecond)
 }
 t.Fatalf("RPC backend %s not reached; last result: %s", want, last)
}

func TestFusionNoBalancerAddresses(t *testing.T) {
 cases := []string{"backend_only", "repeated_update", "backend_replacement", "balancer_added_then_removed", "empty_then_backend"}
 for _, name := range cases { t.Run(name, func(t *testing.T) {
  defer leakcheck.Check(t)
  balancer.Register(newLBBuilderWithFallbackTimeout(time.Minute))
  defer balancer.Register(newLBBuilder())
  f := fusionNewFixture(t)
  defer f.close()
  if name == "empty_then_backend" {
   f.update(nil)
   ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
   _, err := f.client.EmptyCall(ctx, &testpb.Empty{}, grpc.WaitForReady(true))
   cancel()
   if err == nil { t.Fatal("empty resolver unexpectedly served an RPC") }
  }
  f.update(f.addresses(false, f.fallbackA))
  f.wantPeer(t, f.fallbackA)
  if name == "repeated_update" { f.update(f.addresses(false, f.fallbackA)); f.wantPeer(t, f.fallbackA) }
  if name == "backend_replacement" { f.update(f.addresses(false, f.fallbackB)); f.wantPeer(t, f.fallbackB) }
  if name == "balancer_added_then_removed" {
   f.serverList(t)
   f.update(f.addresses(true, f.fallbackA))
   f.wantPeer(t, f.remoteAddress)
   f.update(f.addresses(false, f.fallbackA))
   f.wantPeer(t, f.fallbackA)
  }
 }) }
}


// A withdrawn balancer must not override the resolver's backend-only state.
func (f *fusionFixture) wantOnlyPeer(t *testing.T, want string) {
 t.Helper()
 until := time.Now().Add(600 * time.Millisecond)
 tick := time.NewTicker(20 * time.Millisecond)
 defer tick.Stop()
 for {
  ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
  var selected peer.Peer
  _, err := f.client.EmptyCall(ctx, &testpb.Empty{}, grpc.WaitForReady(true), grpc.Peer(&selected))
  cancel()
  if err != nil || selected.Addr == nil || selected.Addr.String() != want {
   t.Fatalf("withdrawn balancer changed fallback routing: peer=%v error=%v, want %s", selected.Addr, err, want)
  }
  if time.Now().After(until) { return }
  <-tick.C
 }
}

func (f *fusionFixture) currentStream() *fusionLBStream {
 f.lb.mu.Lock()
 defer f.lb.mu.Unlock()
 session := f.lb.active
 if session != nil {
  select { case <-session.done: return nil; default: }
 }
 return session
}
func (f *fusionFixture) waitStream(t *testing.T) *fusionLBStream {
 t.Helper()
 until := time.Now().Add(3*time.Second)
 for time.Now().Before(until) {
  if session := f.currentStream(); session != nil { return session }
  time.Sleep(10*time.Millisecond)
 }
 t.Fatal("no active balancer stream")
 return nil
}
// A successful send acknowledges delivery to this exact server stream, not
// client processing. The negative routing check below remains time-bounded.
func (f *fusionFixture) sendStream(session *fusionLBStream, response *lbpb.LoadBalanceResponse) (bool, error) {
 command := fusionDelivery{response: response, result: make(chan error, 1)}
 timer := time.NewTimer(500*time.Millisecond)
 defer timer.Stop()
 select {
 case <-session.done: return false, nil
 case session.commands <- command:
 case <-timer.C: return false, fmt.Errorf("balancer stream delivery timed out")
 }
 select {
 case <-session.done: return false, nil
 case err := <-command.result: return err == nil, err
 case <-timer.C: return false, fmt.Errorf("balancer stream send timed out")
 }
}
func (f *fusionFixture) listWithToken(token string) *lbpb.LoadBalanceResponse {
 return &lbpb.LoadBalanceResponse{LoadBalanceResponseType:&lbpb.LoadBalanceResponse_ServerList{ServerList:&lbpb.ServerList{Servers:[]*lbpb.Server{{IpAddress:f.remoteIP, Port:int32(f.remotePort), LoadBalanceToken:token}}}}}
}
func (f *fusionFixture) restoreSameList(t *testing.T) {
 t.Helper()
 until := time.Now().Add(3*time.Second)
 for time.Now().Before(until) {
  // Reissue after a replacement handshake too. A correct implementation may
  // either retain a safe stream or close it during withdrawal.
  if session := f.currentStream(); session != nil {
   f.sendStream(session, f.listWithToken(lbToken))
  }
  ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
  var selected peer.Peer
  _, err := f.client.EmptyCall(ctx, &testpb.Empty{}, grpc.WaitForReady(true), grpc.Peer(&selected))
  cancel()
  if err == nil && selected.Addr != nil && selected.Addr.String() == f.remoteAddress { return }
  time.Sleep(10*time.Millisecond)
 }
 t.Fatal("identical server list did not restore balancer routing")
}
func TestFusionWithdrawnBalancer(t *testing.T) {
 for _, name := range []string{"late_server_list", "identical_list_restores"} {
  t.Run(name, func(t *testing.T) {
   defer leakcheck.Check(t)
   balancer.Register(newLBBuilderWithFallbackTimeout(time.Minute))
   defer balancer.Register(newLBBuilder())
   f := fusionNewFixture(t)
   defer f.close()
   f.update(f.addresses(true, f.fallbackA))
   original := f.waitStream(t)
   delivered, err := f.sendStream(original, f.listWithToken(lbToken))
   if err != nil || !delivered { t.Fatalf("initial list was not sent: %v", err) }
   f.wantPeer(t, f.remoteAddress)
   f.update(f.addresses(false, f.fallbackA))
   f.wantPeer(t, f.fallbackA)
   if name == "late_server_list" {
    // Closing the withdrawn stream is valid. If it stays open, establish
    // targeted delivery before observing that fallback routing stays stable.
    _, err := f.sendStream(original, f.listWithToken(lbToken+"-late"))
    if err != nil {
     select { case <-original.done: default: t.Fatal(err) }
    }
    f.wantOnlyPeer(t, f.fallbackA)
   } else {
    f.update(f.addresses(true, f.fallbackA))
    f.restoreSameList(t)
   }
  })
 }
}


// Exercise the legal child-balancer error path for an intentional empty update.
type fusionRejectEmptyBuilder struct { inner balancer.Builder }
func (b *fusionRejectEmptyBuilder) Name() string { return b.inner.Name() }
func (b *fusionRejectEmptyBuilder) Build(cc balancer.ClientConn, opts balancer.BuildOptions) balancer.Balancer {
 return &fusionRejectEmptyBalancer{Balancer: b.inner.Build(cc, opts)}
}
type fusionRejectEmptyBalancer struct { balancer.Balancer }
func (b *fusionRejectEmptyBalancer) UpdateClientConnState(state balancer.ClientConnState) error {
 if len(state.ResolverState.Addresses) == 0 { return balancer.ErrBadResolverState }
 if child, ok := b.Balancer.(balancer.V2Balancer); ok { return child.UpdateClientConnState(state) }
 b.Balancer.HandleResolvedAddrs(state.ResolverState.Addresses, nil)
 return nil
}
func (b *fusionRejectEmptyBalancer) ResolverError(err error) {
 if child, ok := b.Balancer.(balancer.V2Balancer); ok { child.ResolverError(err); return }
 b.Balancer.HandleResolvedAddrs(nil, err)
}
func (b *fusionRejectEmptyBalancer) UpdateSubConnState(sc balancer.SubConn, state balancer.SubConnState) {
 if child, ok := b.Balancer.(balancer.V2Balancer); ok { child.UpdateSubConnState(sc, state); return }
 b.Balancer.HandleSubConnStateChange(sc, state.ConnectivityState)
}
var _ balancer.V2Balancer = (*fusionRejectEmptyBalancer)(nil)

func TestFusionBackendOnlyDoesNotReresolve(t *testing.T) {
 originalChild := balancer.Get("pick_first")
 if originalChild == nil { t.Fatal("missing pick_first child") }
 balancer.Register(&fusionRejectEmptyBuilder{inner: originalChild})
 defer balancer.Register(originalChild)
 defer leakcheck.Check(t)
 balancer.Register(newLBBuilderWithFallbackTimeout(time.Minute))
 defer balancer.Register(newLBBuilder())
 f := fusionNewFixture(t)
 defer f.close()
 f.update(f.addresses(true, f.fallbackA))
 original := f.waitStream(t)
 delivered, err := f.sendStream(original, f.listWithToken(lbToken))
 if err != nil || !delivered { t.Fatalf("initial list was not sent: %v", err) }
 f.wantPeer(t, f.remoteAddress)
 before := atomic.LoadInt64(&f.resolveNowCount)
 f.update(f.addresses(false, f.fallbackA))
 f.wantPeer(t, f.fallbackA)
 f.wantOnlyPeer(t, f.fallbackA)
 if after := atomic.LoadInt64(&f.resolveNowCount); after != before {
  t.Fatalf("backend-only resolver update requested another resolution: before=%d after=%d", before, after)
 }
}
