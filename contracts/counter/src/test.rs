#![cfg(test)]

extern crate std;

use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env};

fn deploy(env: &Env, initial_value: i128, step: i128) -> (Address, Address) {
    let owner = Address::generate(env);
    let contract_id = env.register(Counter, (owner.clone(), initial_value, step));
    (owner, contract_id)
}

#[test]
fn starts_at_initial_value_and_increments_by_step() {
    let env = Env::default();
    let (_owner, contract_id) = deploy(&env, 5, 2);
    let client = CounterClient::new(&env, &contract_id);
    env.mock_all_auths();

    assert_eq!(client.get(), 5);
    assert_eq!(client.increment(), 7);
    assert_eq!(client.increment(), 9);
    assert_eq!(client.get(), 9);
}

#[test]
fn reset_returns_to_initial_value() {
    let env = Env::default();
    let (_owner, contract_id) = deploy(&env, 3, 4);
    let client = CounterClient::new(&env, &contract_id);
    env.mock_all_auths();

    assert_eq!(client.increment(), 7);
    assert_eq!(client.reset(), 3);
    assert_eq!(client.get(), 3);
}

#[test]
fn increment_and_reset_require_owner_auth() {
    let env = Env::default();
    let (owner, contract_id) = deploy(&env, 1, 1);
    let client = CounterClient::new(&env, &contract_id);
    env.mock_all_auths();

    assert_eq!(client.increment(), 2);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, owner);

    assert_eq!(client.reset(), 1);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, owner);

    let env = Env::default();
    let owner = Address::generate(&env);
    let contract_id = env.register(Counter, (owner, 0i128, 1i128));
    let client = CounterClient::new(&env, &contract_id);
    assert!(client.try_increment().is_err());
    assert!(client.try_reset().is_err());
    assert_eq!(client.get(), 0);
}

#[test]
fn overflow_returns_error_without_changing_value() {
    let env = Env::default();
    let (_owner, contract_id) = deploy(&env, i128::MAX - 1, 1);
    let client = CounterClient::new(&env, &contract_id);
    env.mock_all_auths();

    assert_eq!(client.increment(), i128::MAX);
    assert_eq!(client.try_increment().err(), Some(Ok(CounterError::Overflow)));
    assert_eq!(client.get(), i128::MAX);
}

#[test]
fn constructor_rejects_invalid_configuration() {
    let env = Env::default();
    let owner = Address::generate(&env);

    let bad_initial = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let env = Env::default();
        env.register(Counter, (owner.clone(), -1i128, 1i128));
    }));
    assert!(bad_initial.is_err());

    let bad_step = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let env = Env::default();
        env.register(Counter, (owner, 0i128, 0i128));
    }));
    assert!(bad_step.is_err());
}
