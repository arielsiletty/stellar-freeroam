#![cfg(test)]

extern crate std;

use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env, String};

#[test]
fn starts_closed_and_toggles_with_owner_auth() {
    let env = Env::default();
    env.mock_all_auths();
    let owner = Address::generate(&env);
    let name = String::from_str(&env, "Pintu Kota");
    let contract_id = env.register(LockDoor, (owner.clone(), name.clone()));
    let client = LockDoorClient::new(&env, &contract_id);

    assert!(!client.is_open());
    assert_eq!(client.get_door_name(), name);

    assert!(client.open());
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, owner);
    assert!(client.is_open());

    assert!(!client.close());
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, owner);
    assert!(!client.is_open());
}

#[test]
fn open_and_close_require_auth() {
    let env = Env::default();
    let owner = Address::generate(&env);
    let name = String::from_str(&env, "Gate");
    let contract_id = env.register(LockDoor, (owner, name));
    let client = LockDoorClient::new(&env, &contract_id);

    assert!(client.try_open().is_err());
    assert!(client.try_close().is_err());
    assert!(!client.is_open());
}

#[test]
fn accepts_name_at_length_limit() {
    let env = Env::default();
    let owner = Address::generate(&env);
    let name = String::from_str(&env, &"A".repeat(64));
    let contract_id = env.register(LockDoor, (owner, name.clone()));
    let client = LockDoorClient::new(&env, &contract_id);
    assert_eq!(client.get_door_name(), name);
}

#[test]
fn rejects_empty_and_overlong_names() {
    let env = Env::default();
    let owner = Address::generate(&env);
    let empty = String::from_str(&env, "");
    let empty_result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let env = Env::default();
        env.register(LockDoor, (owner.clone(), empty.clone()));
    }));
    assert!(empty_result.is_err());

    let overlong = String::from_str(&env, &"A".repeat(65));
    let overlong_result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let env = Env::default();
        env.register(LockDoor, (owner, overlong));
    }));
    assert!(overlong_result.is_err());
}
