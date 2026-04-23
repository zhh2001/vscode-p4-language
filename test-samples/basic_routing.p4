/* Basic routing example for P4_16 */
// Tests all major syntax highlighting constructs

#include <core.p4>
#include <v1model.p4>
#define MAX_PORTS 255
#ifdef ENABLE_DEBUG
#pragma netro
#endif

// Constants
const bit<16> TYPE_IPV4 = 0x0800;
const bit<16> TYPE_ARP  = 0x0806;

// Custom match kind
match_kind {
    range_match,
    fuzzy
}

@brief("Ethernet header")
header ethernet_t {
    bit<48> dstAddr;
    bit<48> srcAddr;
    bit<16> etherType;
}

header ipv4_t {
    bit<4>  version;
    bit<4>  ihl;
    bit<8>  diffserv;
    bit<16> totalLen;
    bit<16> identification;
    bit<3>  flags;
    bit<13> fragOffset;
    bit<8>  ttl;
    bit<8>  protocol;
    bit<16> hdrChecksum;
    bit<32> srcAddr;
    bit<32> dstAddr;
}

header tcp_t {
    bit<16> srcPort;
    bit<16> dstPort;
    bit<32> seqNo;
    bit<32> ackNo;
    bit<4>  dataOffset;
    bit<3>  res;
    bit<3>  ecn;
    bit<6>  ctrl;
    bit<16> window;
    bit<16> checksum;
    bit<16> urgentPtr;
}

header_union ip_header_u {
    ipv4_t ipv4;
}

struct metadata_t {
    bit<32> nhop_ipv4;
    bit<1>  do_forward;
}

struct headers_t {
    ethernet_t ethernet;
    ipv4_t     ipv4;
    tcp_t      tcp;
}

// Annotations
@name("verify_checksum")
@deprecated
@hidden
@noSideEffects
enum bit<8> IpProtocol {
    TCP  = 8w6,
    UDP  = 8w17,
    ICMP = 8w1
}

typedef bit<9>  PortId_t;
typedef bit<48> MacAddr_t;
type    bit<32> IPv4Addr_t;

extern void log_msg(string msg);
extern Checksum16 {
    void clear();
    void update<T>(in T data);
    bit<16> get();
}

// Parser
parser MyParser(packet_in pkt,
                out headers_t hdr,
                inout metadata_t meta,
                inout standard_metadata_t standard_metadata) {

    state start {
        transition parse_ethernet;
    }

    state parse_ethernet {
        pkt.extract(hdr.ethernet);
        transition select(hdr.ethernet.etherType) {
            TYPE_IPV4 : parse_ipv4;
            TYPE_ARP  : accept;
            default   : reject;
            _         : accept;
        }
    }

    state parse_ipv4 {
        pkt.extract(hdr.ipv4);
        transition select(hdr.ipv4.protocol) {
            8w6     : parse_tcp;
            default : accept;
        }
    }

    state parse_tcp {
        pkt.extract(hdr.tcp);
        transition accept;
    }
}

// Ingress control
control MyIngress(inout headers_t hdr,
                  inout metadata_t meta,
                  inout standard_metadata_t standard_metadata) {

    action drop() {
        mark_to_drop(standard_metadata);
    }

    @name(".nop")
    action nop() { }

    action set_nhop(bit<32> nhop_ipv4, bit<9> port) {
        meta.nhop_ipv4 = nhop_ipv4;
        standard_metadata.egress_spec = port;
        hdr.ipv4.ttl = hdr.ipv4.ttl - 1;
    }

    action set_dmac(bit<48> dmac) {
        hdr.ethernet.dstAddr = dmac;
    }

    table ipv4_lpm {
        key = {
            hdr.ipv4.dstAddr : lpm;
        }
        actions = {
            set_nhop;
            drop;
            NoAction;
        }
        size = 1024;
        default_action = drop();
    }

    table forward {
        key = {
            meta.nhop_ipv4 : exact;
        }
        actions = {
            set_dmac;
            drop;
        }
        size = 512;
        default_action = drop();
    }

    table acl {
        key = {
            hdr.ipv4.srcAddr : ternary;
            hdr.ipv4.dstAddr : ternary;
            hdr.tcp.srcPort  : range;
            hdr.tcp.dstPort  : range;
            hdr.ipv4.protocol : optional;
        }
        actions = {
            drop;
            nop;
        }
        size = 256;
    }

    apply {
        if (hdr.ipv4.isValid()) {
            ipv4_lpm.apply();
            forward.apply();
            if (hdr.tcp.isValid()) {
                acl.apply();
            }
        } else {
            drop();
        }
    }
}

// Egress control
control MyEgress(inout headers_t hdr,
                 inout metadata_t meta,
                 inout standard_metadata_t standard_metadata) {
    action rewrite_mac(bit<48> smac) {
        hdr.ethernet.srcAddr = smac;
    }

    table send_frame {
        key = {
            standard_metadata.egress_port : exact;
        }
        actions = {
            rewrite_mac;
            NoAction;
        }
        size = 256;
        default_action = NoAction();
    }

    apply {
        send_frame.apply();
    }
}

// Deparser
control MyDeparser(packet_out pkt, in headers_t hdr) {
    apply {
        pkt.emit(hdr.ethernet);
        pkt.emit(hdr.ipv4);
        pkt.emit(hdr.tcp);
    }
}

// Verify checksum
control MyVerifyChecksum(inout headers_t hdr, inout metadata_t meta) {
    apply {
        verify_checksum(
            hdr.ipv4.isValid(),
            { hdr.ipv4.version,
              hdr.ipv4.ihl,
              hdr.ipv4.diffserv,
              hdr.ipv4.totalLen,
              hdr.ipv4.identification,
              hdr.ipv4.flags,
              hdr.ipv4.fragOffset,
              hdr.ipv4.ttl,
              hdr.ipv4.protocol,
              hdr.ipv4.srcAddr,
              hdr.ipv4.dstAddr },
            hdr.ipv4.hdrChecksum,
            HashAlgorithm.csum16
        );
    }
}

// Compute checksum
control MyComputeChecksum(inout headers_t hdr, inout metadata_t meta) {
    apply {
        update_checksum(
            hdr.ipv4.isValid(),
            { hdr.ipv4.version,
              hdr.ipv4.ihl,
              hdr.ipv4.diffserv,
              hdr.ipv4.totalLen,
              hdr.ipv4.identification,
              hdr.ipv4.flags,
              hdr.ipv4.fragOffset,
              hdr.ipv4.ttl,
              hdr.ipv4.protocol,
              hdr.ipv4.srcAddr,
              hdr.ipv4.dstAddr },
            hdr.ipv4.hdrChecksum,
            HashAlgorithm.csum16
        );
    }
}

// V1Switch package instantiation
V1Switch(
    MyParser(),
    MyVerifyChecksum(),
    MyIngress(),
    MyEgress(),
    MyComputeChecksum(),
    MyDeparser()
) main;

// Literal tests
const bit<32> hex_val = 32w0xDEADBEEF;
const bit<8>  bin_val = 8w0b11001100;
const bit<16> signed_val = 16s255;
const bit<4>  dec_val = 4w0d10;
const int<8>  neg_val = -42;

// Operator tests
// a ++ b         (concatenation)
// a &&& b        (ternary mask)
// 1..10          (range)
// a |+| b        (saturating add)
// a |-| b        (saturating sub)
// x ? y : z      (ternary conditional)
// a == b != c    (comparison)
// a && b || c    (logical)
// a << 2 >> 1    (shift)
// a & b | c ^ d  (bitwise)

// TODO: add IPv6 support
// FIXME: checksum calculation may be wrong
// HACK: temporary workaround
