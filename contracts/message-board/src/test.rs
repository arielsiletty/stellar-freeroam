#![cfg(test)]

extern crate std;

use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env, String};

#[test]
fn owner_updates_message_and_reads_it_back() {
    let env = Env::default();
    env.mock_all_auths();
    let owner = Address::generate(&env);
    let initial = String::from_str(&env, "hello");
    let contract_id = env.register(MessageBoard, (owner.clone(), initial.clone()));
    let client = MessageBoardClient::new(&env, &contract_id);

    assert_eq!(client.get_message(), initial);
    let updated = String::from_str(&env, "hello from testnet");
    assert_eq!(client.set_message(&updated), updated);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, owner);
    assert_eq!(client.get_message(), updated);
}

#[test]
fn set_message_requires_owner_auth() {
    let env = Env::default();
    let owner = Address::generate(&env);
    let contract_id = env.register(MessageBoard, (owner, String::from_str(&env, "hi")));
    let client = MessageBoardClient::new(&env, &contract_id);

    let next = String::from_str(&env, "unauthorized");
    assert!(client.try_set_message(&next).is_err());
    assert_eq!(client.get_message(), String::from_str(&env, "hi"));
}

#[test]
fn accepts_message_at_length_limit() {
    let env = Env::default();
    env.mock_all_auths();
    let owner = Address::generate(&env);
    let empty = String::from_str(&env, "");
    let contract_id = env.register(MessageBoard, (owner, empty));
    let client = MessageBoardClient::new(&env, &contract_id);

    let max = String::from_str(&env, &"x".repeat(64));
    assert_eq!(client.set_message(&max), max);
    assert_eq!(client.get_message(), max);
}

#[test]
fn rejects_overlong_message_without_changing_state() {
    let env = Env::default();
    env.mock_all_auths();
    let owner = Address::generate(&env);
    let initial = String::from_str(&env, "short");
    let contract_id = env.register(MessageBoard, (owner, initial.clone()));
    let client = MessageBoardClient::new(&env, &contract_id);

    let too_long = String::from_str(&env, &"x".repeat(65));
    assert_eq!(
        client.try_set_message(&too_long).err(),
        Some(Ok(MessageBoardError::MessageTooLong))
    );
    assert_eq!(client.get_message(), initial);
}

#[test]
fn rejects_overlong_initial_message() {
    let env = Env::default();
    let owner = Address::generate(&env);
    let too_long = String::from_str(&env, &"x".repeat(65));
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let env = Env::default();
        env.register(MessageBoard, (owner, too_long));
    }));
    assert!(result.is_err());
}
