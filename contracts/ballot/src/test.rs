#![cfg(test)]

extern crate std;

use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env, String};

fn deploy(env: &Env) -> Address {
    let question = String::from_str(env, "Which colour?");
    let option_a = String::from_str(env, "Blue");
    let option_b = String::from_str(env, "Green");
    env.register(Ballot, (question, option_a, option_b))
}

#[test]
fn votes_increment_selected_option_and_require_voter_auth() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = deploy(&env);
    let client = BallotClient::new(&env, &contract_id);
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);

    assert_eq!(client.vote(&alice, &1), 1);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, alice);

    assert_eq!(client.vote(&bob, &2), 1);
    assert_eq!(
        client.try_vote(&alice, &2).err(),
        Some(Ok(BallotError::AlreadyVoted))
    );
    assert_eq!(
        client.get_counts(),
        VoteCounts {
            option_a: 1,
            option_b: 1
        }
    );
    assert_eq!(client.get_count(&1), 1);
    assert_eq!(client.get_count(&2), 1);
}

#[test]
fn each_address_can_vote_only_once() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = deploy(&env);
    let client = BallotClient::new(&env, &contract_id);
    let voter = Address::generate(&env);

    assert_eq!(client.vote(&voter, &1), 1);
    assert_eq!(
        client.try_vote(&voter, &2).err(),
        Some(Ok(BallotError::AlreadyVoted))
    );
    assert_eq!(
        client.get_counts(),
        VoteCounts {
            option_a: 1,
            option_b: 0
        }
    );
}

#[test]
fn rejects_invalid_option_without_recording_vote() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = deploy(&env);
    let client = BallotClient::new(&env, &contract_id);
    let voter = Address::generate(&env);

    assert_eq!(
        client.try_vote(&voter, &0).err(),
        Some(Ok(BallotError::InvalidOption))
    );
    assert_eq!(
        client.try_vote(&voter, &3).err(),
        Some(Ok(BallotError::InvalidOption))
    );
    assert_eq!(client.vote(&voter, &1), 1);
}

#[test]
fn vote_requires_voter_auth() {
    let env = Env::default();
    let contract_id = deploy(&env);
    let client = BallotClient::new(&env, &contract_id);
    let voter = Address::generate(&env);

    assert!(client.try_vote(&voter, &1).is_err());
    assert_eq!(
        client.get_counts(),
        VoteCounts {
            option_a: 0,
            option_b: 0
        }
    );
}

#[test]
fn exposes_ballot_metadata() {
    let env = Env::default();
    let contract_id = deploy(&env);
    let client = BallotClient::new(&env, &contract_id);
    assert_eq!(client.get_question(), String::from_str(&env, "Which colour?"));
    assert_eq!(client.get_option_a(), String::from_str(&env, "Blue"));
    assert_eq!(client.get_option_b(), String::from_str(&env, "Green"));
}

#[test]
fn accepts_max_text_and_rejects_invalid_text() {
    let env = Env::default();
    let question = String::from_str(&env, &"Q".repeat(64));
    let option_a = String::from_str(&env, &"A".repeat(64));
    let option_b = String::from_str(&env, &"B".repeat(64));
    let contract_id = env.register(Ballot, (question, option_a, option_b));
    let client = BallotClient::new(&env, &contract_id);
    assert_eq!(client.get_question(), String::from_str(&env, &"Q".repeat(64)));

    for (question, option_a, option_b) in [
        (
            String::from_str(&env, ""),
            String::from_str(&env, "A"),
            String::from_str(&env, "B"),
        ),
        (
            String::from_str(&env, "Q"),
            String::from_str(&env, ""),
            String::from_str(&env, "B"),
        ),
        (
            String::from_str(&env, "Q"),
            String::from_str(&env, "A"),
            String::from_str(&env, &"B".repeat(65)),
        ),
    ] {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let env = Env::default();
            env.register(Ballot, (question.clone(), option_a.clone(), option_b.clone()));
        }));
        assert!(result.is_err());
    }
}
